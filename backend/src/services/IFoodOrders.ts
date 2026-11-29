import { createHash } from 'node:crypto';
import { query } from '../config/database';
import { decryptStoreKey } from './AsaasStoreAccounts';
import { notifyIFoodOrder } from './OrderPush';

const api = 'https://merchant-api.ifood.com.br';
const eventsPath = '/events/v1.0/events';
export const ifoodUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function ifoodEncryptionKey() {
  const key = Buffer.from(process.env.IFOOD_CREDENTIAL_ENCRYPTION_KEY ?? '', 'base64');
  return key.length === 32 ? key : null;
}

type Integration = {
  business_id: string;
  merchant_id: string;
  client_id: string;
  encrypted_secret: string;
  configuration_id: string;
};

type Event = {
  id: string;
  fullCode: string;
  orderId: string;
  merchantId: string;
  createdAt: string;
};

type OrderDetails = {
  id: string;
  merchant: { id: string };
  createdAt: string;
  displayId?: string;
  orderType?: string;
  isTest?: boolean;
  extraInfo?: string;
  customer?: { name?: string };
  items: { name: string; quantity: number; observations?: string; options?: { name: string; quantity: number }[] }[];
  total?: { orderAmount?: number };
  payments?: { methods?: {
    method: string; prepaid: boolean; value: number; cash?: { changeFor?: number }; card?: { brand?: string };
  }[] };
  delivery?: {
    deliveredBy?: string;
    observations?: string;
    pickupCode?: string;
    deliveryAddress?: { formattedAddress?: string; complement?: string; neighborhood?: string; city?: string; reference?: string };
  };
  takeout?: { pickupCode?: string; observations?: string };
  schedule?: { deliveryDateTimeStart?: string };
};

const orderStates = new Set([
  'PLACED', 'CONFIRMED', 'PREPARATION_STARTED', 'READY_TO_PICKUP',
  'DISPATCHED', 'CONCLUDED', 'CANCELLED',
]);

class IFoodError extends Error {
  constructor(readonly operation: string, readonly status: number) {
    super(`iFood: ${operation} (HTTP ${status})`);
  }
}

async function request(path: string, init: RequestInit = {}) {
  const response = await fetch(api + path, { ...init, signal: AbortSignal.timeout(8000), redirect: 'error' });
  if (!response.ok) throw new IFoodError(path.split('/')[1], response.status);
  return response;
}

type Token = { accessToken: string; expiresAt: number };
const tokens = new Map<string, Promise<Token>>();

async function authorize(clientId: string, clientSecret: string): Promise<Token> {
  const response = await request('/authentication/v1.0/oauth/token', {
    method: 'POST',
    body: new URLSearchParams({ grantType: 'client_credentials', clientId, clientSecret }),
  });
  const { accessToken, expiresIn } = await response.json() as { accessToken: string; expiresIn: number };
  if (typeof accessToken !== 'string' || !accessToken || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new Error('Resposta de autenticação inválida.');
  }
  return { accessToken, expiresAt: Date.now() + expiresIn * 1000 };
}

async function accessToken(clientId: string, clientSecret: string) {
  const key = createHash('sha256').update(JSON.stringify([clientId, clientSecret])).digest('hex');
  let pending = tokens.get(key);
  if (pending && (await pending).expiresAt <= Date.now() + 60_000) {
    if (tokens.get(key) === pending) tokens.delete(key);
    pending = tokens.get(key);
  }
  if (!pending) {
    if (tokens.size >= 500) tokens.delete(tokens.keys().next().value!);
    pending = authorize(clientId, clientSecret).catch((error) => {
      if (tokens.get(key) === pending) tokens.delete(key);
      throw error;
    });
    tokens.set(key, pending);
  }
  return { token: await pending, invalidate: () => {
    if (tokens.get(key) === pending) tokens.delete(key);
  } };
}

async function importEvent(store: Integration, event: Event, headers: Record<string, string>) {
  if (!orderStates.has(event.fullCode)) return;
  if (!ifoodUuid.test(event.orderId) || !Number.isFinite(Date.parse(event.createdAt))) {
    throw new Error('Evento de pedido inválido.');
  }
  const { rows } = await query(
    'SELECT 1 FROM ifood_orders WHERE business_id = $1 AND external_id = $2',
    [store.business_id, event.orderId],
  );
  if (!rows.length) {
    const response = await request(`/order/v1.0/orders/${event.orderId}`, { headers });
    const order = await response.json() as OrderDetails;
    if (order.id?.toLowerCase() !== event.orderId.toLowerCase()
        || order.merchant?.id?.toLowerCase() !== store.merchant_id
        || !Number.isFinite(Date.parse(order.createdAt)) || !Array.isArray(order.items)) {
      throw new Error('Detalhes do pedido inválidos.');
    }
    const details = {
      displayId: order.displayId,
      orderType: order.orderType,
      isTest: order.isTest,
      extraInfo: order.extraInfo,
      customerName: order.customer?.name,
      items: order.items.map(({ name, quantity, observations, options }) => ({
        name, quantity, observations,
        options: Array.isArray(options) ? options.map(({ name, quantity }) => ({ name, quantity })) : [],
      })),
      total: order.total?.orderAmount,
      payments: Array.isArray(order.payments?.methods) ? order.payments.methods.map(
        ({ method, prepaid, value, cash, card }) => ({
          method, prepaid, value, changeFor: cash?.changeFor, cardBrand: card?.brand,
        })) : [],
      address: [
        order.delivery?.deliveryAddress?.formattedAddress, order.delivery?.deliveryAddress?.complement,
        order.delivery?.deliveryAddress?.neighborhood, order.delivery?.deliveryAddress?.city,
      ].filter(Boolean).join(', '),
      deliveryNotes: [
        order.delivery?.deliveryAddress?.reference, order.delivery?.observations, order.takeout?.observations,
      ].filter(Boolean).join(' · '),
      deliveredBy: order.delivery?.deliveredBy,
      pickupCode: order.delivery?.pickupCode ?? order.takeout?.pickupCode,
      scheduledFor: order.schedule?.deliveryDateTimeStart,
    };
    const inserted = await query(
      `INSERT INTO ifood_orders (business_id, external_id, created_at, status, status_at, details)
       SELECT business_id, $2, $3, $4, $5, $6 FROM ifood_integrations
       WHERE business_id = $1 AND configuration_id = $7 AND enabled
       ON CONFLICT (business_id, external_id) DO NOTHING RETURNING id`,
      [store.business_id, event.orderId, order.createdAt, event.fullCode, event.createdAt, details, store.configuration_id],
    );
    if (inserted.rows[0] && !order.isTest && !['CANCELLED', 'CONCLUDED'].includes(event.fullCode)) {
      notifyIFoodOrder(store.business_id, inserted.rows[0].id);
    }
  }
  const updated = await query(
    `UPDATE ifood_orders o SET status = CASE WHEN o.status_at < $4 THEN $3 ELSE o.status END,
       status_at = GREATEST(o.status_at, $4)
     FROM ifood_integrations i WHERE o.business_id = $1 AND o.external_id = $2
       AND i.business_id = o.business_id AND i.configuration_id = $5 AND i.enabled`,
    [store.business_id, event.orderId, event.fullCode, event.createdAt, store.configuration_id],
  );
  if (!updated.rowCount) throw new Error('A configuração da integração mudou.');
}

async function pollStore(store: Integration, key: Buffer, started: number) {
  const secret = decryptStoreKey(store.encrypted_secret, key, store.business_id, store.merchant_id);
  const { token, invalidate } = await accessToken(store.client_id, secret);
  const headers = {
    Authorization: `Bearer ${token.accessToken}`,
    'x-polling-merchants': store.merchant_id,
    excludeHeartbeat: 'true',
  };
  try {
    const response = await request(eventsPath + ':polling?categories=FOOD', { headers });
    if (response.status === 204) return;
    const events = await response.json() as Event[];
    if (!Array.isArray(events)) throw new Error('Resposta de eventos inválida.');
    const seen = new Set<string>();
    const acknowledged = new Set<string>();
    let failed = false;
    for (const event of events) {
      if (Date.now() - started >= 25_000) break;
      if (!event || !ifoodUuid.test(event.id) || event.merchantId?.toLowerCase() !== store.merchant_id) continue;
      if (seen.has(event.id)) continue;
      seen.add(event.id);
      try {
        await importEvent(store, event, headers);
        acknowledged.add(event.id);
      } catch (error) {
        if (error instanceof IFoodError && error.status === 401) invalidate();
        failed = true;
      }
    }
    if (acknowledged.size) {
      await request(eventsPath + '/acknowledgment', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify([...acknowledged].map((id) => ({ id }))),
      });
    }
    if (failed) throw new Error('Há pedidos aguardando nova tentativa de importação.');
  } catch (error) {
    if (error instanceof IFoodError && [401, 403].includes(error.status)) invalidate();
    throw error;
  }
}

function errorMessage(error: unknown) {
  if (error instanceof IFoodError) {
    if (error.status === 401) return 'O iFood recusou as credenciais. Confira o Client ID e o Client Secret.';
    if (error.status === 403) return 'O iFood negou o acesso. Confira a autorização da loja e os módulos do aplicativo.';
    return error.message;
  }
  return 'Falha ao sincronizar com o iFood. O backend vai tentar novamente.';
}

export async function pollIFoodOrders() {
  const key = ifoodEncryptionKey();
  if (!key) return;
  const started = Date.now();
  const { rows } = await query(
    `WITH due AS (
       SELECT i.business_id FROM ifood_integrations i JOIN businesses b ON b.id = i.business_id
       JOIN users u ON u.id = b.owner_id
       WHERE i.enabled AND i.next_poll_at <= now() AND b.deleted_at IS NULL
         AND b.status = 'active' AND u.status = 'active'
       ORDER BY i.next_poll_at LIMIT 20 FOR UPDATE OF i SKIP LOCKED
     )
     UPDATE ifood_integrations i SET next_poll_at = now() + interval '2 minutes'
     FROM due WHERE i.business_id = due.business_id RETURNING i.*`,
  );
  await Promise.allSettled((rows as Integration[]).map(async (store) => {
    let message = null;
    try {
      await pollStore(store, key, started);
    } catch (error) {
      message = errorMessage(error);
    }
    await query(
      `UPDATE ifood_integrations SET next_poll_at = GREATEST(now(), $3::timestamptz +
         CASE WHEN $4::text IS NULL THEN interval '30 seconds' ELSE interval '1 minute' END),
       last_success_at = CASE WHEN $4::text IS NULL THEN now() ELSE last_success_at END, last_error = $4
       WHERE business_id = $1 AND configuration_id = $2`,
      [store.business_id, store.configuration_id, new Date(started), message],
    );
  }));
}

export async function nextIFoodPoll(): Promise<Date | null> {
  if (!ifoodEncryptionKey()) return null;
  const { rows } = await query(
    `SELECT MIN(i.next_poll_at) AS due FROM ifood_integrations i JOIN businesses b ON b.id = i.business_id
     JOIN users u ON u.id = b.owner_id WHERE i.enabled AND b.deleted_at IS NULL
       AND b.status = 'active' AND u.status = 'active'`,
  );
  return new Date(Math.min(rows[0].due?.getTime() ?? Infinity, Date.now() + 30_000));
}
