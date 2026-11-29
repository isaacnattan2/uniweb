import { Response } from 'express';
import { query } from '../config/database';
import { AuthRequest } from '../middleware/auth';

interface CashbackRule {
  scope: 'store' | 'category' | 'product';
  target: string;
  rate: number;
}

const productIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function calculateCashback(
  items: { subtotal: bigint; discount: bigint; product: { id: string; category: string | null } }[],
  rules: CashbackRule[],
) {
  const rates = new Map(rules.map(({ scope, target, rate }) => [`${scope}:${target}`, rate]));
  const weighted = items.reduce((sum, { subtotal, discount, product }) => {
    const category = product.category?.trim().toLowerCase();
    const rate = rates.get(`product:${product.id}`) ?? rates.get(`category:${category ?? ''}`) ?? rates.get('store:') ?? 0;
    return sum + (subtotal - discount) * BigInt(rate);
  }, 0n);
  return (weighted + 5000n) / 10000n;
}

export async function listCashbackRules(req: AuthRequest, res: Response) {
  const { rows } = await query(
    'SELECT scope, target, rate FROM business_cashback_rules WHERE business_id = $1 ORDER BY scope, target', [req.params.id],
  );
  res.json(rows);
}

export async function setCashbackRule(req: AuthRequest, res: Response) {
  const { id: businessId } = req.params;
  const { scope, target: input, rate } = req.body ?? {};
  const target = scope === 'store' ? '' : typeof input === 'string' ? input.trim().toLowerCase() : '';
  if (!['store', 'category', 'product'].includes(scope) || !Number.isInteger(rate) || rate < 0 || rate > 10000 ||
      (scope === 'category' && (!target || target.length > 100)) ||
      (scope === 'product' && !productIdPattern.test(target))) {
    return res.status(400).json({ error: 'Revise o alcance e a porcentagem de cashback.' });
  }
  if (rate === 0) {
    await query('DELETE FROM business_cashback_rules WHERE business_id = $1 AND scope = $2 AND target = $3',
      [businessId, scope, target]);
    return res.sendStatus(204);
  }
  if (scope === 'product') {
    const result = await query('SELECT 1 FROM products WHERE business_id = $1 AND id = $2 AND deleted_at IS NULL', [businessId, target]);
    if (!result.rows.length) return res.status(400).json({ error: 'Selecione um produto desta loja.' });
  }
  if (scope === 'category') {
    const result = await query(
      `SELECT 1 FROM marketplace_categories WHERE kind = 'product' AND value = $2
       UNION ALL SELECT 1 FROM products WHERE business_id = $1 AND LOWER(TRIM(category)) = $2 AND deleted_at IS NULL
       LIMIT 1`, [businessId, target],
    );
    if (!result.rows.length) return res.status(400).json({ error: 'Selecione uma categoria válida.' });
  }
  await query(
    `INSERT INTO business_cashback_rules (business_id, scope, target, rate) VALUES ($1, $2, $3, $4)
     ON CONFLICT (business_id, scope, target) DO UPDATE SET rate = EXCLUDED.rate`, [businessId, scope, target, rate],
  );
  return res.json({ scope, target, rate });
}
