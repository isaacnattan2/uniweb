import type { PoolClient } from 'pg';
import { lockCart } from './CustomerCart';
import { notifyOrderEvent } from './OrderPush';
import { wakeWork } from './WorkEvents';

export async function settleAsaasOrders(client: PoolClient, id: string, paid: boolean, userId?: string) {
  let changedIds: string[] = [];
  let newOrders: string[] = [];
  let cashbackOrders: string[] = [];
  let cancelledDispatch = false;
  if (paid) {
    const { rows } = await client.query(
      `UPDATE orders SET payment_status = 'paid',
         order_status = CASE WHEN order_status = 'pending' THEN 'confirmed' ELSE order_status END
       WHERE asaas_checkout_id = $1 AND order_status IN ('pending', 'cancelled') AND
         (payment_status = 'pending' OR (payment_status = 'failed' AND order_status = 'cancelled'
           AND EXISTS (SELECT 1 FROM delivery_dispatch j WHERE j.order_id = orders.id)))
       RETURNING id, order_status, delivery_type, delivery_status, cashback_cents`, [id]
    );
    cashbackOrders = rows.filter((order) => order.order_status === 'confirmed' && BigInt(order.cashback_cents ?? 0) > 0n)
      .map((order) => order.id);
    changedIds = rows.filter((order) => order.order_status === 'confirmed' &&
      order.delivery_type === 'delivery' && order.delivery_status === 'pending').map((order) => order.id);
    const dispatch = await client.query(
      `UPDATE delivery_dispatch j SET
         state = CASE WHEN o.order_status = 'cancelled' THEN 'cancelled'
           WHEN j.slot_at IS NULL THEN 'searching' WHEN j.slot_at < NOW() + INTERVAL '10 minutes' THEN 'needs_choice' ELSE 'scheduled' END,
         search_until = CASE WHEN j.slot_at IS NULL THEN NOW() + INTERVAL '5 minutes' ELSE j.slot_at + INTERVAL '15 minutes' END,
         promised_at = CASE WHEN j.slot_at IS NULL THEN NOW() + GREATEST(j.promised_at - o.created_at, make_interval(mins => j.duration_minutes + 5))
           ELSE j.promised_at END,
         refund_state = CASE WHEN o.order_status = 'cancelled' THEN 'pending' ELSE j.refund_state END
       FROM orders o WHERE o.id = j.order_id AND o.id = ANY($1::uuid[]) AND j.state IN ('payment_pending','cancelled')
       RETURNING j.order_id, j.state`,
      [rows.map((order) => order.id)]
    );
    newOrders = dispatch.rows.filter((job) => job.state !== 'cancelled').map((job) => job.order_id);
    cancelledDispatch = dispatch.rows.some((job) => job.state === 'cancelled');
    if (newOrders.length) {
      const { rows: stops } = await client.query(
        'SELECT order_id FROM delivery_route_stops WHERE route_order_id = ANY($1::uuid[]) AND order_id <> route_order_id', [newOrders]);
      newOrders.push(...stops.map((stop) => stop.order_id));
    }
    if (userId && rows.length) {
      await lockCart(client, userId);
      const ids = rows.filter((order) => order.order_status === 'confirmed').map((order) => order.id);
      await client.query(
        `WITH purchased AS (
           SELECT product_id, SUM(quantity)::int AS quantity FROM order_items WHERE order_id = ANY($2::uuid[]) GROUP BY product_id
         ), removed AS (
           DELETE FROM customer_cart_items c USING purchased p
           WHERE c.user_id = $1 AND c.product_id = p.product_id AND c.quantity <= p.quantity
         )
         UPDATE customer_cart_items c SET quantity = c.quantity - p.quantity FROM purchased p
         WHERE c.user_id = $1 AND c.product_id = p.product_id AND c.quantity > p.quantity`,
        [userId, ids],
      );
      newOrders.push(...rows.filter((order) => order.order_status === 'confirmed' && order.delivery_type === 'pickup')
        .map((order) => order.id));
    }
  } else {
    const { rows } = await client.query(
      `WITH cancelled AS (
         UPDATE orders SET payment_status = 'failed', order_status = 'cancelled'
         WHERE asaas_checkout_id = $1 AND payment_status = 'pending' AND order_status = 'pending'
         RETURNING id
       ), restock AS (
         SELECT i.product_id, SUM(i.quantity) AS units FROM order_items i
         JOIN cancelled c ON c.id = i.order_id GROUP BY i.product_id
       ), updated_stock AS (
         UPDATE products p SET stock = p.stock + r.units FROM restock r WHERE p.id = r.product_id
       )
       SELECT id FROM cancelled`, [id]
    );
    changedIds = rows.map((order) => order.id);
    await client.query("UPDATE delivery_dispatch SET state = 'cancelled' WHERE order_id = ANY($1::uuid[]) AND state = 'payment_pending'", [changedIds]);
    await client.query(
      `UPDATE orders SET payment_status = 'failed' WHERE asaas_checkout_id = $1
       AND payment_status = 'pending' AND order_status = 'cancelled'`, [id]
    );
  }
  return { changedIds, newOrders, cashbackOrders, paid, cancelledDispatch };
}

export function notifyAsaasSettlement(settlement?: Awaited<ReturnType<typeof settleAsaasOrders>>) {
  if (!settlement) return;
  if (settlement.newOrders.length) wakeWork('dispatch');
  if (settlement.cancelledDispatch) wakeWork('refunds');
  notifyOrderEvent('new', settlement.newOrders);
  notifyOrderEvent('cashback', settlement.cashbackOrders);
  notifyOrderEvent(settlement.paid ? 'ready' : 'cancelled', settlement.changedIds);
}
