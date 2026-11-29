import { Request, Response } from 'express';
import { query } from '../config/database';
import { notifyOrderEvent } from '../services/OrderPush';
import { cancelOwnedOrder } from './CustomerOrderCancellation';

export async function listStoreOrders(req: Request, res: Response) {
  const offset = req.query.offset ?? '0';
  if (typeof offset !== 'string' || !/^[0-9]{1,9}$/.test(offset)) {
    return res.status(400).json({ error: 'Página inválida.' });
  }
  const pageSize = 20;
  const orderId = req.query.orderId;
  if (orderId !== undefined && (typeof orderId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(orderId))) {
    return res.sendStatus(400);
  }
  const { rows } = await query(
    `SELECT * FROM (
     SELECT o.id, o.order_number, o.created_at, o.total::text, o.order_status::text AS status, o.payment_status::text,
            o.delivery_type::text, o.delivery_status::text, (COALESCE(lead.delivery_driver_id, o.delivery_driver_id) IS NOT NULL) AS delivery_assigned,
            j.state::text AS dispatch_state, j.slot_at, stop.collected_at, NULL::jsonb AS ifood
     FROM orders o LEFT JOIN delivery_route_stops stop ON stop.order_id = o.id
     LEFT JOIN orders lead ON lead.id = stop.route_order_id
     LEFT JOIN delivery_dispatch j ON j.order_id = COALESCE(stop.route_order_id, o.id)
     WHERE o.business_id = $1 AND o.deleted_at IS NULL AND NOT o.passenger_ride${orderId ? ' AND o.id = $4' : ''}
     UNION ALL
     SELECT i.id, COALESCE(i.details->>'displayId', i.external_id::text), i.created_at, i.details->>'total', i.status,
            NULL, NULL, NULL, false, NULL, NULL, NULL, i.details
     FROM ifood_orders i WHERE i.business_id = $1${orderId ? ' AND i.id = $4' : ''}
     ) AS store_orders ORDER BY created_at DESC NULLS LAST, id LIMIT $2 OFFSET $3`,
    orderId ? [req.params.id, pageSize + 1, 0, orderId] : [req.params.id, pageSize + 1, Number(offset)]
  );
  res.set('Cache-Control', 'no-store');
  return res.json({ items: rows.slice(0, pageSize), nextOffset: rows.length > pageSize ? Number(offset) + pageSize : null });
}

export async function updateStoreOrder(req: Request, res: Response) {
  const { id, orderId } = req.params;
  const action = req.body?.action;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId) ||
      (action !== 'requeue' && action !== 'cancel')) {
    return res.status(400).json({ error: 'Pedido ou ação inválida.' });
  }
  const requeue = action === 'requeue';
  if (!requeue) {
    const managed = await cancelOwnedOrder(orderId, id, true);
    if (managed.found) {
      if (managed.shared_route) return res.status(409).json({ error: 'Encaminhe ao suporte o cancelamento de entrega com várias coletas.' });
      if (managed.blocked && !managed.changed) return res.status(409).json({ error: 'A retirada já ocorreu. Encaminhe este pedido ao suporte.' });
      if (managed.changed) notifyOrderEvent('cancelled', [orderId], managed.offered_driver_id);
      return res.sendStatus(204);
    }
  }
  const result = await query(
    `WITH changed AS (
       UPDATE orders SET order_status = ${requeue ? "'confirmed'" : "'cancelled'"},
         delivery_status = ${requeue ? "'pending'" : "'cancelled'"},
         delivery_driver_id = ${requeue ? 'NULL' : 'delivery_driver_id'},
         delivery_confirmation_code = NULL, delivery_confirmation_attempts = 0,
         delivery_confirmation_retry_at = NULL, updated_at = NOW()
       WHERE id = $1 AND business_id = $2 AND deleted_at IS NULL AND NOT passenger_ride
         AND NOT EXISTS (SELECT 1 FROM delivery_dispatch j WHERE j.order_id = orders.id)
         AND NOT EXISTS (SELECT 1 FROM delivery_route_stops s WHERE s.order_id = orders.id)
         AND order_status IN ('pending', 'confirmed', 'processing')
         AND ${requeue
           ? "payment_status = 'paid' AND delivery_type = 'delivery' AND delivery_status = 'cancelled' AND delivery_driver_id IS NOT NULL"
           : "delivery_status IS DISTINCT FROM 'delivered'"}
       RETURNING id
     ), updated_delivery AS (
       UPDATE deliveries d SET status = ${requeue ? "'pending'" : "'cancelled'"},
         driver_id = ${requeue ? 'NULL' : 'd.driver_id'},
         tracking_latitude = NULL, tracking_longitude = NULL, tracking_updated_at = NULL, tracking_route_requested_at = NULL,
         updated_at = NOW()
       FROM changed c WHERE d.order_id = c.id AND d.deleted_at IS NULL
     )${requeue ? '' : `, restock AS (
       SELECT i.product_id, SUM(i.quantity) AS units FROM order_items i
       JOIN changed c ON c.id = i.order_id GROUP BY i.product_id
     ), updated_stock AS (
       UPDATE products p SET stock = p.stock + r.units FROM restock r WHERE p.id = r.product_id
     )`}
     SELECT id FROM changed`,
    [orderId, id]
  );
  if (!result.rowCount) return res.status(409).json({ error: 'O pedido não está mais disponível para esta ação.' });
  notifyOrderEvent(requeue ? 'ready' : 'cancelled', [orderId]);
  return res.sendStatus(204);
}
