import crypto from 'crypto';

/**
 * Receipt image storage on Cloudinary (signed upload, no SDK needed).
 * Env: CLOUDINARY_URL (cloudinary://KEY:SECRET@CLOUD_NAME) or
 *      CLOUDINARY_CLOUD_NAME + CLOUDINARY_API_KEY + CLOUDINARY_API_SECRET
 */
function creds(): { cloud: string; key: string; secret: string } | null {
  const url = process.env.CLOUDINARY_URL;
  if (url) {
    const m = url.match(/^cloudinary:\/\/([^:]+):([^@]+)@(.+)$/);
    if (m) return { key: m[1], secret: m[2], cloud: m[3] };
  }
  const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = process.env;
  return cloud && key && secret ? { cloud, key, secret } : null;
}

export function cloudinaryConfigured(): boolean {
  return creds() !== null;
}

const MAX_BYTES = 5 * 1024 * 1024;

export class UploadError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** Accepts a data URL (png/jpeg/webp) and returns the hosted https URL. */
export async function uploadReceipt(dataUrl: string, folderName?: string): Promise<string> {
  const c = creds();
  if (!c) throw new UploadError('Receipt upload is not available right now. Please contact support.', 503);

  const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new UploadError('Please upload a PNG, JPG or WEBP image.');
  const approxBytes = Math.floor((m[2].length * 3) / 4);
  if (approxBytes > MAX_BYTES) throw new UploadError('Image is too large. Maximum size is 5 MB.');

  const folder = folderName || process.env.CLOUDINARY_FOLDER || 'receipts';
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = crypto
    .createHash('sha1')
    .update(`folder=${folder}&timestamp=${timestamp}${c.secret}`)
    .digest('hex');

  const form = new FormData();
  form.append('file', dataUrl);
  form.append('api_key', c.key);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  form.append('signature', signature);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${c.cloud}/image/upload`, { method: 'POST', body: form });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok || !body.secure_url) {
    console.error('[cloudinary] upload failed:', res.status, body?.error?.message);
    throw new UploadError('Could not store the receipt image. Please try again.', 502);
  }
  return String(body.secure_url);
}
