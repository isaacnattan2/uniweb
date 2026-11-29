import type { Response } from 'express';
import type { PoolClient } from 'pg';
import pool, { query } from '../config/database';
import type { AuthRequest } from '../middleware/auth';
import { cartProductId } from './CustomerCart';

const activeOrder = "order_status IS DISTINCT FROM 'cancelled' AND deleted_at IS NULL";
const earned = `payment_status = 'paid' AND ${activeOrder}`;
const reservedOrUsed = "payment_status IN ('pending', 'paid')";

export async function getCashbackBalance(userId: string, db: Pick<PoolClient, 'query'> = pool): Promise<bigint> {
  const { rows } = await db.query(
    `SELECT GREATEST(0,
       COALESCE(SUM(cashback_cents) FILTER (WHERE ${earned}), 0) -
       COALESCE(SUM(cashback_used_cents) FILTER (WHERE ${reservedOrUsed}), 0)
     ) AS balance FROM orders
     WHERE user_id = $1 AND NOT passenger_ride AND (cashback_cents > 0 OR cashback_used_cents > 0)`,
    [userId],
  );
  return BigInt(rows[0].balance);
}

export async function getCustomerCashback(req: AuthRequest, res: Response) {
  if (req.userType !== 'customer' || !req.userId) return res.sendStatus(403);
  const [balance, { rows: credits }] = await Promise.all([
    getCashbackBalance(req.userId),
    query(
      `SELECT id, cashback_cents AS cents FROM orders WHERE user_id = $1 AND NOT passenger_ride
       AND cashback_cents > 0 AND ${earned} AND cashback_notified_at IS NULL ORDER BY created_at DESC LIMIT 50`,
      [req.userId],
    ),
  ]);
  res.set('Cache-Control', 'no-store').json({ balanceCents: balance.toString(), credits });
}

export async function acknowledgeCashback(req: AuthRequest, res: Response) {
  if (req.userType !== 'customer' || !req.userId) return res.sendStatus(403);
  const ids: unknown = req.body?.orderIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > 50 ||
      ids.some((id) => typeof id !== 'string' || !cartProductId.test(id))) return res.sendStatus(400);
  await query(
    `UPDATE orders SET cashback_notified_at = NOW() WHERE user_id = $1 AND id = ANY($2::uuid[])
     AND NOT passenger_ride AND cashback_cents > 0 AND ${earned} AND cashback_notified_at IS NULL`,
    [req.userId, ids],
  );
  return res.sendStatus(204);
}

export function distributeCashback<T extends { subtotal: bigint; discount: bigint }>(items: T[], amount: bigint, base: bigint) {
  let cumulative = 0n;
  return items.map((item) => {
    const previous = cumulative;
    cumulative += item.subtotal - item.discount;
    return { ...item, discount: item.discount + (cumulative * amount / base - previous * amount / base) };
  });
}

export function limitCashback(maximum: bigint, canApply: (amount: bigint) => boolean) {
  let lower = 0n;
  let upper = maximum;
  while (lower < upper) {
    const midpoint = (lower + upper + 1n) / 2n;
    if (canApply(midpoint)) lower = midpoint;
    else upper = midpoint - 1n;
  }
  return lower;
}
