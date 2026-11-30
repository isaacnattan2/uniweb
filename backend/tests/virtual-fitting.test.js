const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
const db = require('../dist/config/database');
const { generateToken } = require('../dist/config/jwt');
const app = require('../dist/app').default;
const { catalogKey, processVirtualFitting } = require('../dist/services/VirtualFitting');

test('isolates customer photos and keeps measurements out of the Runpod request', async t => {
  const userId = 'f16cad2e-c08a-47ff-9847-e657f747a15a';
  const photoId = '1e749b69-d4df-46e6-877a-900e784f6b1f';
  const productId = '179e350a-7ca8-466c-a644-e9f328cfcc72';
  const jobId = '31086114-5c58-46df-9a61-3c9b96388a5d';
  const catalogKeyForTest = 'products/demo-2026-11/moda-8-ed72bf71d0c59efe.jpg';
  const catalogImage = 'https://storage.example.test/catalog/' + catalogKeyForTest;
  const settings = {
    AWS_ENDPOINT_URL_S3: 'https://storage.example.test',
    AWS_REGION: 'us-east-2',
    AWS_ACCESS_KEY_ID: 'test-key',
    AWS_SECRET_ACCESS_KEY: 'test-secret',
    NEON_STORAGE_BUCKET: 'catalog',
    VIRTUAL_FITTING_PRIVATE_BUCKET: 'private-fitting',
    RUNPOD_API_KEY: 'test-key',
    RUNPOD_VIRTUAL_FITTING_ENDPOINT: 'example',
    ONESIGNAL_WEB_APP_ID: 'test-app',
    ONESIGNAL_WEB_API_KEY: 'test-web-key',
    ONESIGNAL_WEB_ORIGIN: 'https://uniweb.example.test',
  };
  const previous = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const objects = [];
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  t.mock.method(S3Client.prototype, 'send', async command => {
    assert.ok(command instanceof GetObjectCommand);
    objects.push(command.input);
    return { ContentLength: jpeg.length, Body: { transformToByteArray: async () => jpeg } };
  });

  let processing = false;
  let role = 'customer';
  let savedMeasurements;
  let pendingNotification = false;
  t.mock.method(db, 'query', async (sql, values) => {
    if (sql.includes('SELECT id, user_type FROM users')) return { rows: [{ id: userId, user_type: role }], rowCount: 1 };
    if (sql.includes('SELECT owner_id FROM businesses')) {
      return { rows: [{ owner_id: values[0] === productId ? userId : photoId }], rowCount: 1 };
    }
    if (sql.includes('SELECT enabled FROM virtual_fitting_stores')) return { rows: [{ enabled: true }], rowCount: 1 };
    if (sql.includes('SELECT f.product_id, f.image_url')) {
      assert.deepEqual(values, [productId]);
      return { rows: [{ product_id: productId, image_url: catalogImage },
        { product_id: photoId, image_url: 'https://other.test/products/external.jpg' }], rowCount: 2 };
    }
    if (sql.includes('INSERT INTO virtual_fitting_measurement_profiles')) {
      assert.equal(values[0], userId);
      savedMeasurements = values[1];
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('DELETE FROM virtual_fitting_measurement_profiles')) {
      assert.deepEqual(values, [userId]);
      savedMeasurements = undefined;
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('SELECT id, mime_type FROM virtual_fitting_photos')) {
      assert.deepEqual(values, [photoId, userId]);
      return { rows: [], rowCount: 0 };
    }
    assert.ok(processing, sql);
    if (sql.includes('SET notification_attempts = notification_attempts + 1')) return pendingNotification ?
      { rows: [{ id: jobId, user_id: userId, status: 'completed', notification_attempts: 1 }], rowCount: 1 } : { rows: [], rowCount: 0 };
    if (sql.includes('SET notification_next_at = NULL')) {
      assert.deepEqual(values, [jobId]);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FOR UPDATE SKIP LOCKED')) return pendingNotification ? { rows: [], rowCount: 0 } : { rows: [{
      id: jobId, status: 'submitting', user_id: userId, product_id: productId, photo_id: photoId,
      measurements: { chest: 90 },
    }], rowCount: 1 };
    if (sql.includes('JOIN virtual_fitting_stores')) return { rows: [{
      image_url: catalogImage, category: 'tops', photo_type: 'flat-lay',
    }], rowCount: 1 };
    if (sql.includes('AND user_id = $2')) {
      assert.deepEqual(values, [photoId, userId]);
      return { rows: [{ id: photoId }], rowCount: 1 };
    }
    if (sql.includes("SET status = 'processing'")) {
      assert.deepEqual(values, [jobId, 'remote-job']);
      return { rows: [], rowCount: 1 };
    }
    assert.match(sql, /expires_at <= now/);
    return { rows: [], rowCount: 0 };
  });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api/virtual-fitting`;
  const headers = { Authorization: 'Bearer ' + generateToken({ id: userId }) };
  const response = await fetch(`${base}/photos/${photoId}/image`, { headers });
  assert.equal(response.status, 404);
  await response.text();
  assert.deepEqual(objects, []);
  assert.equal(catalogKey('https://other.test/catalog/products/' + productId + '.jpg'), null);
  assert.equal(catalogKey(catalogImage), catalogKeyForTest);
  assert.equal(catalogKey('https://storage.example.test/catalog/products/../avatars/profile.jpg'), null);

  async function updateMeasurements(measurements) {
    return fetch(`${base}/measurements`, {
      method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: photoId, measurements }),
    });
  }
  const invalid = await updateMeasurements({ chest: '90' });
  assert.equal(invalid.status, 400);
  await invalid.text();
  const save = await updateMeasurements({ chest: 90, waist: 74.5 });
  assert.equal(save.status, 200);
  assert.deepEqual(await save.json(), { measurements: { chest: 90, waist: 74.5 } });
  assert.deepEqual(savedMeasurements, { chest: 90, waist: 74.5 });
  const clear = await updateMeasurements({});
  assert.equal(clear.status, 200);
  await clear.text();
  assert.equal(savedMeasurements, undefined);

  role = 'business';
  const ownStore = await fetch(`${base}/stores/${productId}`, { headers });
  assert.equal(ownStore.status, 200);
  assert.deepEqual(await ownStore.json(), { enabled: true });
  const ownStatuses = await fetch(`${base}/stores/${productId}?products=1`, { headers });
  assert.equal(ownStatuses.status, 200);
  assert.deepEqual(await ownStatuses.json(), { enabled: true, configuredProductIds: [productId] });
  const otherStore = await fetch(`${base}/stores/${photoId}?products=1`, { headers });
  assert.equal(otherStore.status, 403);
  await otherStore.text();
  const write = await fetch(`${base}/stores/${productId}`, { method: 'PUT', headers });
  assert.equal(write.status, 403);
  await write.text();

  processing = true;
  const remote = t.mock.method(global, 'fetch', async (url, request) => {
    if (pendingNotification) {
      assert.equal(url, 'https://api.onesignal.com/notifications');
      const notification = JSON.parse(request.body);
      assert.deepEqual(notification.include_aliases, { external_id: [userId] });
      assert.equal(notification.idempotency_key, jobId);
      assert.equal(notification.url, 'https://uniweb.example.test/account#fitting-account-title');
      assert.match(notification.headings.en, /prova virtual está pronta/);
      return new Response('{}');
    }
    assert.equal(url, 'https://api.runpod.ai/v2/example/run');
    assert.deepEqual(JSON.parse(request.body).input, {
      person_image_base64: jpeg.toString('base64'), garment_image_base64: jpeg.toString('base64'),
      category: 'tops', garment_photo_type: 'flat-lay',
    });
    return new Response(JSON.stringify({ id: 'remote-job' }));
  });
  await processVirtualFitting();
  assert.equal(remote.mock.callCount(), 1);
  assert.deepEqual(objects.map(object => object.Bucket).sort(), ['catalog', 'private-fitting']);
  pendingNotification = true;
  await processVirtualFitting();
  assert.equal(remote.mock.callCount(), 2);
});
