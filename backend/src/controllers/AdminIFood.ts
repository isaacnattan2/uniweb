import { Request, Response } from 'express';
import { query } from '../config/database';
import { encryptStoreKey } from '../services/AsaasStoreAccounts';
import { ifoodEncryptionKey, ifoodUuid } from '../services/IFoodOrders';
import { wakeWork } from '../services/WorkEvents';

const fields = 'merchant_id, client_id, enabled, last_success_at, last_error';

export async function readIFoodIntegration(req: Request, res: Response) {
  const { id } = req.params;
  if (!ifoodUuid.test(id)) return res.sendStatus(400);
  const { rows } = await query(
    `SELECT ${fields} FROM businesses b LEFT JOIN ifood_integrations i ON i.business_id = b.id
     WHERE b.id = $1 AND b.deleted_at IS NULL`, [id],
  );
  if (!rows.length) return res.sendStatus(404);
  const [settings] = rows;
  return res.set('Cache-Control', 'no-store').json({
    ...settings, enabled: settings.enabled ?? false, serverReady: Boolean(ifoodEncryptionKey()),
  });
}

export async function saveIFoodIntegration(req: Request, res: Response) {
  const { id } = req.params;
  const { enabled } = req.body ?? {};
  const merchantId = typeof req.body?.merchantId === 'string' ? req.body.merchantId.trim().toLowerCase() : '';
  const clientId = typeof req.body?.clientId === 'string' ? req.body.clientId.trim() : '';
  const clientSecret = typeof req.body?.clientSecret === 'string' ? req.body.clientSecret.trim() : '';
  if (!ifoodUuid.test(id) || typeof enabled !== 'boolean' || !ifoodUuid.test(merchantId)
      || !clientId || clientId.length > 256 || clientSecret.length > 2048) {
    return res.status(400).json({ error: 'Informe o Merchant ID e o Client ID válidos.' });
  }
  const key = ifoodEncryptionKey();
  if ((enabled || clientSecret) && !key) {
    return res.status(503).json({ error: 'Configure a chave de criptografia do iFood no backend.' });
  }

  const encryptedSecret = clientSecret && key ? encryptStoreKey(clientSecret, key, id.toLowerCase(), merchantId) : null;
  try {
    const { rows } = await query(encryptedSecret
      ? `INSERT INTO ifood_integrations (business_id, merchant_id, client_id, encrypted_secret, enabled)
         SELECT id, $2, $3, $4, $5 FROM businesses WHERE id = $1 AND deleted_at IS NULL
         ON CONFLICT (business_id) DO UPDATE SET merchant_id = EXCLUDED.merchant_id, client_id = EXCLUDED.client_id,
           encrypted_secret = EXCLUDED.encrypted_secret, enabled = EXCLUDED.enabled, next_poll_at = now(),
           configuration_id = gen_random_uuid(), last_success_at = NULL, last_error = NULL
         RETURNING ${fields}`
      : `UPDATE ifood_integrations i SET enabled = $5, configuration_id = gen_random_uuid(),
           next_poll_at = now(), last_success_at = NULL, last_error = NULL
         FROM businesses b WHERE i.business_id = $1 AND b.id = i.business_id AND b.deleted_at IS NULL
           AND i.merchant_id = $2 AND i.client_id = $3 AND $4::text IS NULL
         RETURNING ${fields}`,
      [id, merchantId, clientId, encryptedSecret, enabled],
    );
    if (!rows.length) {
      return res.status(400).json({ error: 'Confira a loja e informe o Client Secret ao cadastrar ou alterar as credenciais.' });
    }
    wakeWork('ifood');
    return res.set('Cache-Control', 'no-store').json({ ...rows[0], serverReady: Boolean(key) });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      return res.status(409).json({ error: 'Este Merchant ID já está vinculado a outra loja da Uni.' });
    }
    throw error;
  }
}
