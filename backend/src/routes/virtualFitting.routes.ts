import { randomUUID } from 'crypto';
import { NextFunction, Response, Router } from 'express';
import multer from 'multer';
import { getClient, query } from '../config/database';
import { AuthRequest, authMiddleware, requireAdmin, requireBusinessAccess, requireProductAccess } from '../middleware/auth';
import {
  catalogKey, deleteFittingImage, eligibleFittingProduct, fittingAvailable, fittingStorageAvailable, imageType, maxPhotoBytes,
  readFittingImage, virtualFittingCategories, writeFittingImage,
} from '../services/VirtualFitting';
import { wakeWork } from '../services/WorkEvents';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxPhotoBytes, files: 1, fields: 2 } });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const jobFields = 'id, product_name, status, measurements, size_chart, created_at, expires_at';
function validMeasurements(value: unknown) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([key, measurement]) => ['chest', 'waist', 'hips'].includes(key) &&
      typeof measurement === 'number' && Number.isFinite(measurement) && measurement >= 20 && measurement <= 300));
}

const route = (fn: (req: AuthRequest, res: Response) => Promise<unknown>) =>
  (req: AuthRequest, res: Response, next: NextFunction) => { void fn(req, res).catch(next); };

router.param('id', (req, res, next, id) => {
  if (!uuid.test(id)) return res.status(400).json({ error: 'Identificador inválido.' });
  next();
});

router.get('/availability/:id', route(async (req, res) => {
  if (!fittingAvailable()) return res.json({ available: false });
  const { rows: [product] } = await query(eligibleFittingProduct, [req.params.id]);
  const available = Boolean(product && catalogKey(product.image_url));
  res.json({ available, category: available ? product.category : undefined, sizeChart: available ? product.size_chart : undefined });
}));

router.use(authMiddleware);

router.get('/stores/:id', requireBusinessAccess, route(async (req, res) => {
  const { rows: [store] } = await query('SELECT enabled FROM virtual_fitting_stores WHERE business_id = $1', [req.params.id]);
  const enabled = Boolean(store?.enabled);
  if (req.query.products !== '1') return res.json({ enabled });

  const { rows } = await query(`SELECT f.product_id, f.image_url
    FROM virtual_fitting_products f JOIN products p ON p.id = f.product_id
    WHERE p.business_id = $1 AND p.deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM product_images i WHERE i.product_id = p.id AND i.image_url = f.image_url)`, [req.params.id]);
  res.json({ enabled, configuredProductIds: rows.filter(row => catalogKey(row.image_url)).map(row => row.product_id) });
}));

router.put('/stores/:id', requireAdmin, route(async (req, res) => {
  if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'Informe se o provador está habilitado.' });
  const result = await query(`INSERT INTO virtual_fitting_stores (business_id, enabled)
    SELECT id, $2 FROM businesses WHERE id = $1 AND deleted_at IS NULL
    ON CONFLICT (business_id) DO UPDATE SET enabled = EXCLUDED.enabled RETURNING enabled`, [req.params.id, req.body.enabled]);
  if (!result.rowCount) return res.status(404).json({ error: 'Loja indisponível.' });
  res.json(result.rows[0]);
}));

router.get('/products/:id', requireProductAccess, route(async (req, res) => {
  const { rows: [product] } = await query(`SELECT COALESCE(s.enabled, false) AS enabled, f.image_url, f.category, f.photo_type, f.size_chart
    FROM products p LEFT JOIN virtual_fitting_stores s ON s.business_id = p.business_id
    LEFT JOIN virtual_fitting_products f ON f.product_id = p.id WHERE p.id = $1`, [req.params.id]);
  res.json(product);
}));

router.put('/products/:id', requireProductAccess, route(async (req, res) => {
  const { imageUrl, category, photoType, sizeChart = '' } = req.body ?? {};
  if (imageUrl === null) {
    await query('DELETE FROM virtual_fitting_products WHERE product_id = $1', [req.params.id]);
    return res.sendStatus(204);
  }
  if (typeof imageUrl !== 'string' || !catalogKey(imageUrl)) {
    return res.status(400).json({ error: 'Selecione uma foto JPEG, PNG ou WebP salva no catálogo do Uniweb.' });
  }
  if (!virtualFittingCategories.includes(category) || !['flat-lay', 'model'].includes(photoType) ||
    typeof sizeChart !== 'string' || sizeChart.length > 1200) {
    return res.status(400).json({ error: 'Confira o tipo da peça, como ela aparece na foto e o limite de 1200 caracteres da tabela.' });
  }
  const result = await query(`INSERT INTO virtual_fitting_products (product_id, image_url, category, photo_type, size_chart)
    SELECT p.id, $2, $3, $4, $5 FROM products p JOIN virtual_fitting_stores s ON s.business_id = p.business_id AND s.enabled
    WHERE p.id = $1 AND p.deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM product_images i WHERE i.product_id = p.id AND i.image_url = $2)
    ON CONFLICT (product_id) DO UPDATE SET image_url = EXCLUDED.image_url, category = EXCLUDED.category,
      photo_type = EXCLUDED.photo_type, size_chart = EXCLUDED.size_chart RETURNING product_id`,
  [req.params.id, imageUrl, category, photoType, sizeChart.trim()]);
  if (!result.rowCount) return res.status(400).json({ error: 'Ative o provador da loja e selecione uma foto salva no produto.' });
  res.sendStatus(204);
}));

router.use((req: AuthRequest, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  if (req.userType !== 'customer') return res.status(403).json({ error: 'Disponível para contas de cliente.' });
  next();
});

router.get('/account', route(async (req, res) => {
  if (!fittingStorageAvailable()) return res.json({ available: false, photos: [], jobs: [] });
  const [photos, jobs, stores, profile] = await Promise.all([
    query('SELECT id, created_at FROM virtual_fitting_photos WHERE user_id = $1 AND saved ORDER BY created_at DESC', [req.userId]),
    query(`SELECT ${jobFields} FROM virtual_fitting_jobs WHERE user_id = $1 AND expires_at > now() ORDER BY created_at DESC LIMIT 20`, [req.userId]),
    query(`SELECT 1 FROM virtual_fitting_stores s JOIN businesses b ON b.id = s.business_id JOIN users u ON u.id = b.owner_id
      WHERE s.enabled AND b.status = 'active' AND b.deleted_at IS NULL AND u.status = 'active' LIMIT 1`),
    query('SELECT measurements FROM virtual_fitting_measurement_profiles WHERE user_id = $1', [req.userId]),
  ]);
  const canUpload = fittingAvailable() && Boolean(stores.rowCount);
  const measurements = profile.rows[0]?.measurements ?? {};
  res.json({
    available: canUpload || Boolean(photos.rowCount || jobs.rowCount || profile.rowCount),
    canUpload, photos: photos.rows, jobs: jobs.rows, measurements,
  });
}));

router.put('/measurements', route(async (req, res) => {
  const measurements = req.body?.measurements;
  if (!validMeasurements(measurements)) return res.status(400).json({ error: 'Confira as medidas em centímetros.' });
  if (Object.keys(measurements).length) {
    await query(`INSERT INTO virtual_fitting_measurement_profiles (user_id, measurements) VALUES ($1, $2)
      ON CONFLICT (user_id) DO UPDATE SET measurements = EXCLUDED.measurements`, [req.userId, measurements]);
  } else {
    await query('DELETE FROM virtual_fitting_measurement_profiles WHERE user_id = $1', [req.userId]);
  }
  res.json({ measurements });
}));

router.use((req, res, next) => {
  if (!fittingStorageAvailable()) return res.status(503).json({ error: 'O provador está temporariamente indisponível.' });
  next();
});

router.post('/photos', (req, res, next) => {
  if (!fittingAvailable()) return res.status(503).json({ error: 'O provador está temporariamente indisponível.' });
  upload.single('photo')(req, res, (error) => {
    if (error) return res.status(400).json({ error: 'Envie uma única foto de até 3 MB.' });
    next();
  });
}, route(async (req, res) => {
  const data = req.file?.buffer;
  const type = data && imageType(data);
  if (!data || !type) return res.status(400).json({ error: 'Envie uma foto JPEG, PNG ou WebP.' });
  const saved = req.body.save === 'true';
  const id = randomUUID();
  const client = await getClient();
  let uploaded = false;
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.userId]);
    const { rows: [counts] } = await client.query(`SELECT count(*) FILTER (WHERE saved)::int AS saved,
      count(*) FILTER (WHERE NOT saved AND expires_at > now())::int AS temporary
      FROM virtual_fitting_photos WHERE user_id = $1`, [req.userId]);
    if (saved ? counts.saved >= 5 : counts.temporary >= 5) {
      await client.query('ROLLBACK');
      return res.status(429).json({ error: saved ? 'Sua galeria comporta até 5 fotos.' : 'Limite temporário de envios alcançado.' });
    }
    await writeFittingImage(`photos/${id}`, data, type);
    uploaded = true;
    const result = await client.query(`INSERT INTO virtual_fitting_photos (id, user_id, mime_type, saved, expires_at)
      VALUES ($1, $2, $3, $4, CASE WHEN $4 THEN NULL ELSE now() + interval '1 hour' END)
      RETURNING id, created_at`, [id, req.userId, type, saved]);
    await client.query('COMMIT');
    if (!saved) wakeWork('virtualFitting');
    res.status(201).json(result.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    if (uploaded) await deleteFittingImage(`photos/${id}`);
    throw error;
  } finally {
    client.release();
  }
}));

router.get('/photos/:id/image', route(async (req, res) => {
  const { rows: [photo] } = await query(`SELECT id, mime_type FROM virtual_fitting_photos WHERE id = $1 AND user_id = $2
    AND (expires_at IS NULL OR expires_at > now())`, [req.params.id, req.userId]);
  if (!photo) return res.sendStatus(404);
  res.type(photo.mime_type).send(await readFittingImage(`photos/${photo.id}`));
}));

router.delete('/photos/:id', route(async (req, res) => {
  const { rows: [photo] } = await query('SELECT id FROM virtual_fitting_photos WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
  if (!photo) return res.sendStatus(404);
  await deleteFittingImage(`photos/${photo.id}`);
  await query('DELETE FROM virtual_fitting_photos WHERE id = $1 AND user_id = $2', [photo.id, req.userId]);
  res.sendStatus(204);
}));

router.post('/jobs', route(async (req, res) => {
  if (!fittingAvailable()) return res.status(503).json({ error: 'O provador está temporariamente indisponível.' });
  const { productId, photoId, requestId, measurements = {}, saveMeasurements = false } = req.body ?? {};
  if (![productId, photoId, requestId].every(value => typeof value === 'string' && uuid.test(value)) ||
    !validMeasurements(measurements) || typeof saveMeasurements !== 'boolean') {
    return res.status(400).json({ error: 'Confira a foto, a peça e as medidas em centímetros.' });
  }
  const client = await getClient();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.userId]);
    const prior = await client.query(`SELECT ${jobFields} FROM virtual_fitting_jobs WHERE user_id = $1 AND request_id = $2`, [req.userId, requestId]);
    if (prior.rowCount) {
      await client.query('COMMIT');
      return res.status(202).json(prior.rows[0]);
    }
    const { rows: [product] } = await client.query(eligibleFittingProduct, [productId]);
    const photo = await client.query(`SELECT id FROM virtual_fitting_photos WHERE id = $1 AND user_id = $2
      AND (expires_at IS NULL OR expires_at > now())`, [photoId, req.userId]);
    if (!product || !catalogKey(product.image_url) || !photo.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Peça ou foto indisponível para prova.' });
    }
    await client.query('SELECT id FROM businesses WHERE id = $1 FOR UPDATE', [product.business_id]);
    const { rows: [limits] } = await client.query(`SELECT
      count(*) FILTER (WHERE user_id = $1 AND status IN ('queued','submitting','processing'))::int AS active,
      count(*) FILTER (WHERE user_id = $1)::int AS customer,
      count(*) FILTER (WHERE business_id = $2)::int AS store
      FROM virtual_fitting_jobs WHERE created_at > now() - interval '24 hours' AND (user_id = $1 OR business_id = $2)`,
    [req.userId, product.business_id]);
    if (limits.active || limits.customer >= 5 || limits.store >= 30) {
      await client.query('ROLLBACK');
      return res.status(429).json({ error: limits.active ? 'Você já tem uma prova em andamento.' : 'Limite diário de provas atingido.' });
    }
    const result = await client.query(`INSERT INTO virtual_fitting_jobs
      (id, user_id, business_id, product_id, product_name, photo_id, request_id, measurements, size_chart)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${jobFields}`,
    [randomUUID(), req.userId, product.business_id, productId, product.name, photoId, requestId, measurements, product.size_chart]);
    if (saveMeasurements && Object.keys(measurements).length) {
      await client.query(`INSERT INTO virtual_fitting_measurement_profiles (user_id, measurements) VALUES ($1, $2)
        ON CONFLICT (user_id) DO UPDATE SET measurements = virtual_fitting_measurement_profiles.measurements || EXCLUDED.measurements`,
      [req.userId, measurements]);
    }
    await client.query('COMMIT');
    wakeWork('virtualFitting');
    res.status(202).json(result.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));

router.get('/jobs/:id/image', route(async (req, res) => {
  const result = await query(`SELECT id FROM virtual_fitting_jobs WHERE id = $1 AND user_id = $2
    AND status = 'completed' AND expires_at > now()`, [req.params.id, req.userId]);
  if (!result.rowCount) return res.sendStatus(404);
  res.type('image/jpeg').send(await readFittingImage(`results/${req.params.id}`));
}));

export default router;
