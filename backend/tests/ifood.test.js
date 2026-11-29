const { test } = require('node:test');
const assert = require('node:assert/strict');
const database = require('../dist/config/database');
const { encryptStoreKey } = require('../dist/services/AsaasStoreAccounts');
const { pollIFoodOrders } = require('../dist/services/IFoodOrders');

test('iFood confirma eventos da loja depois de persistir, sem importar o mesmo pedido duas vezes', async (t) => {
  const merchantId = '00000000-0000-0000-0000-000000000001';
  const businessId = '00000000-0000-0000-0000-000000000002';
  const orderId = '00000000-0000-0000-0000-000000000003';
  const key = Buffer.alloc(32, 42);
  const originalKey = process.env.IFOOD_CREDENTIAL_ENCRYPTION_KEY;
  process.env.IFOOD_CREDENTIAL_ENCRYPTION_KEY = key.toString('base64');
  t.after(() => {
    if (originalKey === undefined) delete process.env.IFOOD_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.IFOOD_CREDENTIAL_ENCRYPTION_KEY = originalKey;
  });
  const store = {
    business_id: businessId, merchant_id: merchantId, client_id: 'test-client',
    encrypted_secret: encryptStoreKey('test-secret', key, businessId, merchantId),
    configuration_id: '00000000-0000-0000-0000-000000000004',
  };
  const event = {
    id: '00000000-0000-0000-0000-000000000005', fullCode: 'PLACED', orderId, merchantId,
    createdAt: '2026-11-29T14:00:00Z',
  };
  const foreignEvent = { ...event, id: orderId, merchantId: businessId };
  let stored = false;
  let detailRequests = 0;
  let acknowledgments = 0;
  let syncError = null;
  let failInsert = true;

  t.mock.method(database, 'query', async (sql, params) => {
    if (sql.includes('WITH due AS')) return { rows: [store] };
    if (sql.includes('SELECT 1 FROM ifood_orders')) return { rows: stored ? [{}] : [] };
    if (sql.includes('INSERT INTO ifood_orders')) {
      assert.equal(params[0], businessId);
      assert.equal(params[1], orderId);
      assert.equal(params[5].items[0].name, 'Café');
      if (failInsert) throw Error('Falha simulada.');
      stored = true;
      return { rows: [{ id: orderId }] };
    }
    if (sql.includes('UPDATE ifood_orders')) return { rowCount: Number(stored) };
    if (sql.includes('last_success_at')) {
      syncError = params[3];
      return { rowCount: 1 };
    }
    assert.fail('Consulta inesperada.');
  });
  t.mock.method(global, 'fetch', async (url, options) => {
    if (url.endsWith('/oauth/token')) {
      assert.equal(options.body.get('grantType'), 'client_credentials');
      assert.equal(options.body.get('clientSecret'), 'test-secret');
      return Response.json({ accessToken: 'test-token', expiresIn: 21600 });
    }
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    assert.equal(options.headers['x-polling-merchants'], merchantId);
    if (url.includes('events:polling')) return Response.json([event, event, foreignEvent]);
    if (url.endsWith('/orders/' + orderId)) {
      detailRequests++;
      return Response.json({
        id: orderId, merchant: { id: merchantId }, isTest: true, createdAt: event.createdAt,
        items: [{ name: 'Café', quantity: 1 }],
      });
    }
    assert.ok(url.endsWith('/events/acknowledgment'));
    assert.ok(stored);
    assert.deepEqual(JSON.parse(options.body), [{ id: event.id }]);
    acknowledgments++;
    return new Response(null, { status: 202 });
  });

  await pollIFoodOrders();
  assert.equal(acknowledgments, 0);
  assert.ok(syncError);
  failInsert = false;
  await pollIFoodOrders();
  await pollIFoodOrders();
  assert.equal(syncError, null);
  assert.equal(detailRequests, 2);
  assert.equal(acknowledgments, 2);
});
