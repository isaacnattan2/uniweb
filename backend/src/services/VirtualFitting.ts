import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import { query } from '../config/database';
import { notifyVirtualFitting } from './OrderPush';

export const maxPhotoBytes = 3 * 1024 * 1024;
export const virtualFittingCategories = ['tops', 'bottoms', 'one-pieces'];

export function fittingStorageAvailable() {
  const env = process.env;
  return Boolean(env.AWS_ENDPOINT_URL_S3 && env.AWS_REGION && env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY &&
    env.VIRTUAL_FITTING_PRIVATE_BUCKET && env.NEON_STORAGE_BUCKET &&
    env.VIRTUAL_FITTING_PRIVATE_BUCKET !== env.NEON_STORAGE_BUCKET);
}

export function fittingAvailable() {
  const env = process.env;
  return fittingStorageAvailable() && Boolean(env.RUNPOD_API_KEY && /^[a-z0-9]+$/.test(env.RUNPOD_VIRTUAL_FITTING_ENDPOINT || ''));
}

function storage() {
  const endpoint = new URL(process.env.AWS_ENDPOINT_URL_S3!);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('Endpoint de armazenamento inválido');
  }
  return new S3Client({
    endpoint: endpoint.toString(), region: process.env.AWS_REGION, forcePathStyle: true,
    credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID!, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY! },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
}

export function catalogKey(imageUrl: string) {
  if (!process.env.AWS_ENDPOINT_URL_S3 || !process.env.NEON_STORAGE_BUCKET) return null;
  const prefix = `${process.env.AWS_ENDPOINT_URL_S3.replace(/\/+$/, '')}/${encodeURIComponent(process.env.NEON_STORAGE_BUCKET)}/`;
  const key = imageUrl.startsWith(prefix) ? imageUrl.slice(prefix.length) : '';
  return /^products\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(jpe?g|png|webp)$/i.test(key) ? key : null;
}

export function imageType(data: Buffer) {
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export async function readFittingImage(key: string, catalog = false) {
  const client = storage();
  try {
    const result = await client.send(new GetObjectCommand({
      Bucket: catalog ? process.env.NEON_STORAGE_BUCKET : process.env.VIRTUAL_FITTING_PRIVATE_BUCKET, Key: key,
    }), { abortSignal: AbortSignal.timeout(15_000) });
    if (!result.Body || (result.ContentLength || 0) > maxPhotoBytes) {
      if (result.Body instanceof Readable) result.Body.destroy();
      throw new Error('Imagem acima do limite');
    }
    const data = Buffer.from(await result.Body.transformToByteArray());
    if (data.length > maxPhotoBytes || !imageType(data)) throw new Error('Imagem inválida');
    return data;
  } finally {
    client.destroy();
  }
}

export async function writeFittingImage(key: string, data: Buffer, type: string) {
  const client = storage();
  try {
    await client.send(new PutObjectCommand({
      Bucket: process.env.VIRTUAL_FITTING_PRIVATE_BUCKET, Key: key, Body: data, ContentType: type,
      CacheControl: 'private, no-store',
    }), { abortSignal: AbortSignal.timeout(15_000) });
  } finally {
    client.destroy();
  }
}

export async function deleteFittingImage(key: string) {
  const client = storage();
  try {
    await client.send(new DeleteObjectCommand({ Bucket: process.env.VIRTUAL_FITTING_PRIVATE_BUCKET, Key: key }),
      { abortSignal: AbortSignal.timeout(15_000) });
  } finally {
    client.destroy();
  }
}

export const eligibleFittingProduct = `
  SELECT p.id, p.name, p.business_id, f.image_url, f.category, f.photo_type, f.size_chart
  FROM products p JOIN businesses b ON b.id = p.business_id JOIN users u ON u.id = b.owner_id
  JOIN virtual_fitting_stores s ON s.business_id = b.id AND s.enabled
  JOIN virtual_fitting_products f ON f.product_id = p.id
  WHERE p.id = $1 AND p.status = 'active' AND b.status = 'active' AND u.status = 'active'
    AND p.deleted_at IS NULL AND b.deleted_at IS NULL AND p.stock > 0
    AND EXISTS (SELECT 1 FROM product_images i WHERE i.product_id = p.id AND i.image_url = f.image_url)`;

interface RunpodJob {
  id?: string;
  status?: string;
  output?: { image_base64?: string };
}

async function runpodRequest(path: string, input?: object): Promise<RunpodJob> {
  const response = await fetch(`https://api.runpod.ai/v2/${process.env.RUNPOD_VIRTUAL_FITTING_ENDPOINT}/${path}`, {
    method: input ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${process.env.RUNPOD_API_KEY}`, 'Content-Type': 'application/json' },
    body: input ? JSON.stringify(input) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Runpod HTTP ${response.status}`);
  return await response.json() as RunpodJob;
}

export async function nextVirtualFittingCheck() {
  if (!fittingStorageAvailable()) return null;
  const result = await query(`
    SELECT min(due_at) AS due_at FROM (
      SELECT next_check_at AS due_at FROM virtual_fitting_jobs WHERE $1 AND status IN ('queued','submitting','processing')
      UNION ALL SELECT expires_at FROM virtual_fitting_jobs
      UNION ALL SELECT expires_at FROM virtual_fitting_photos WHERE NOT saved
      UNION ALL SELECT notification_next_at FROM virtual_fitting_jobs WHERE notification_next_at IS NOT NULL
    ) due`, [fittingAvailable()]);
  return result.rows[0].due_at;
}

async function sendPendingFittingNotification() {
  const { rows: [job] } = await query(`
    UPDATE virtual_fitting_jobs SET notification_attempts = notification_attempts + 1,
      notification_next_at = now() + interval '1 minute'
    WHERE id = (SELECT id FROM virtual_fitting_jobs WHERE notification_next_at <= now()
      AND expires_at > now() ORDER BY notification_next_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id, user_id, status, notification_attempts`);
  if (!job) return;

  const sent = await notifyVirtualFitting(job.user_id, job.id, job.status === 'completed');
  if (sent || job.notification_attempts >= 3) {
    await query('UPDATE virtual_fitting_jobs SET notification_next_at = NULL WHERE id = $1', [job.id]);
  }
}

export async function processVirtualFitting() {
  if (!fittingStorageAvailable()) return;
  const expiredPhotos = await query('SELECT id FROM virtual_fitting_photos WHERE NOT saved AND expires_at <= now() LIMIT 10');
  for (const { id } of expiredPhotos.rows) {
    await deleteFittingImage(`photos/${id}`);
    await query('DELETE FROM virtual_fitting_photos WHERE id = $1', [id]);
  }
  const expiredJobs = await query('SELECT id, status FROM virtual_fitting_jobs WHERE expires_at <= now() LIMIT 10');
  for (const { id, status } of expiredJobs.rows) {
    if (status === 'completed' || status === 'processing' || status === 'failed') await deleteFittingImage(`results/${id}`);
    await query('DELETE FROM virtual_fitting_jobs WHERE id = $1 AND expires_at <= now()', [id]);
  }
  await sendPendingFittingNotification();
  if (!fittingAvailable()) return;

  const claimed = await query(`
    UPDATE virtual_fitting_jobs SET
      status = CASE WHEN status = 'queued' THEN 'submitting' WHEN status = 'submitting' THEN 'failed' ELSE status END,
      notification_next_at = CASE WHEN status = 'submitting' THEN now() ELSE notification_next_at END,
      next_check_at = now() + interval '90 seconds'
    WHERE id = (SELECT id FROM virtual_fitting_jobs
      WHERE next_check_at <= now() AND expires_at > now() AND status IN ('queued','submitting','processing')
      ORDER BY next_check_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING *`);
  const job = claimed.rows[0];
  if (!job || job.status === 'failed') return;

  try {
    if (job.status === 'submitting') {
      const [product, photo] = await Promise.all([
        query(eligibleFittingProduct, [job.product_id]),
        query('SELECT id FROM virtual_fitting_photos WHERE id = $1 AND user_id = $2 AND (expires_at IS NULL OR expires_at > now())', [job.photo_id, job.user_id]),
      ]);
      const item = product.rows[0];
      const key = item && catalogKey(item.image_url);
      if (!key || !photo.rowCount) throw new Error('Produto ou foto indisponível');
      const [person, garment] = await Promise.all([
        readFittingImage(`photos/${job.photo_id}`), readFittingImage(key, true),
      ]);
      const submitted = await runpodRequest('run', { input: {
        person_image_base64: person.toString('base64'), garment_image_base64: garment.toString('base64'),
        category: item.category, garment_photo_type: item.photo_type,
      }, policy: { ttl: 300_000 } });
      if (typeof submitted.id !== 'string') throw new Error('Runpod não retornou o identificador da prova');
      await query(`UPDATE virtual_fitting_jobs SET status = 'processing', remote_id = $2,
        next_check_at = now() + interval '5 seconds' WHERE id = $1`, [job.id, submitted.id]);
      return;
    }

    const result = await runpodRequest(`status/${encodeURIComponent(job.remote_id)}`);
    if (result.status === 'IN_QUEUE' || result.status === 'IN_PROGRESS') {
      await query("UPDATE virtual_fitting_jobs SET next_check_at = now() + interval '8 seconds' WHERE id = $1", [job.id]);
      return;
    }
    const encoded = result.output?.image_base64;
    if (result.status !== 'COMPLETED' || typeof encoded !== 'string' || encoded.length > maxPhotoBytes * 4 / 3 + 4) {
      throw new Error('Runpod não retornou uma imagem');
    }
    const data = Buffer.from(encoded, 'base64');
    if (imageType(data) !== 'image/jpeg') throw new Error('Resultado do provador inválido');
    await writeFittingImage(`results/${job.id}`, data, 'image/jpeg');
    await query("UPDATE virtual_fitting_jobs SET status = 'completed', notification_next_at = now() WHERE id = $1", [job.id]);
  } catch (error) {
    console.error('Falha no processamento do provador', job.id, error instanceof Error ? error.message : 'erro desconhecido');
    await query("UPDATE virtual_fitting_jobs SET status = 'failed', notification_next_at = now() WHERE id = $1", [job.id]);
  }
}
