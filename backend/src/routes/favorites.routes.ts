import { Router } from 'express';
import { query } from '../config/database';
import { requireCustomer } from '../controllers/CustomerAccount';
import { AuthRequest, authMiddleware } from '../middleware/auth';
import { cartProductId } from '../services/CustomerCart';

const router = Router();
router.use(authMiddleware, requireCustomer);

const columns = 'p.id, p.business_id, b.name AS business_name, p.name, p.price, p.stock, image.image_url';
const catalog = `JOIN businesses b ON b.id = p.business_id
  JOIN users u ON u.id = b.owner_id
  LEFT JOIN LATERAL (
    SELECT image_url FROM product_images WHERE product_id = p.id ORDER BY order_index, id LIMIT 1
  ) image ON TRUE`;
const visible = `p.status = 'active' AND p.deleted_at IS NULL AND b.status = 'active'
  AND b.deleted_at IS NULL AND u.status = 'active'`;

router.get('/', async (req: AuthRequest, res, next) => {
  try {
    const { rows } = await query(
      `SELECT ${columns} FROM customer_favorites f JOIN products p ON p.id = f.product_id
       ${catalog} WHERE f.user_id = $1 AND ${visible} ORDER BY f.created_at DESC, p.id`, [req.userId],
    );
    return res.json(rows);
  } catch (error) {
    return next(error);
  }
});

router.put('/:productId', async (req: AuthRequest, res, next) => {
  if (!cartProductId.test(req.params.productId)) return res.sendStatus(400);
  try {
    const { rows } = await query(
      `WITH product AS (
         SELECT ${columns} FROM products p ${catalog} WHERE p.id = $2 AND ${visible}
       ), saved AS (
         INSERT INTO customer_favorites (user_id, product_id) SELECT $1, id FROM product
         ON CONFLICT (user_id, product_id) DO NOTHING
       )
       SELECT * FROM product`, [req.userId, req.params.productId],
    );
    if (!rows.length) return res.status(404).json({ error: 'Este produto não está mais disponível.' });
    return res.json(rows[0]);
  } catch (error) {
    return next(error);
  }
});

router.delete('/:productId', async (req: AuthRequest, res, next) => {
  if (!cartProductId.test(req.params.productId)) return res.sendStatus(400);
  try {
    await query('DELETE FROM customer_favorites WHERE user_id = $1 AND product_id = $2', [req.userId, req.params.productId]);
    return res.sendStatus(204);
  } catch (error) {
    return next(error);
  }
});

export default router;
