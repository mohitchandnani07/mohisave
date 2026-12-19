import crypto from 'node:crypto';
import { env } from '../config/env.js';

function sign(data, secret = env.sessionSecret) {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

export function sanitizeDownloadFilename(rawName, fallbackExt = 'mp4') {
  const safeBase = String(rawName || 'mohisave-video')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72) || 'mohisave-video';

  const ext = String(fallbackExt || 'mp4').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4';
  if (safeBase.toLowerCase().endsWith(`.${ext}`)) {
    return safeBase;
  }
  return `${safeBase}.${ext}`;
}

export function createDownloadToken(payload, options = {}) {
  const {
    ttlSeconds = env.downloadTokenTtlSeconds,
    secret = env.sessionSecret,
  } = options;

  const claims = {
    url: payload.url,
    filename: sanitizeDownloadFilename(payload.filename, payload.ext || 'mp4'),
    contentType: payload.contentType || 'video/mp4',
    expectedBytes: Number.isFinite(payload.expectedBytes) ? payload.expectedBytes : null,
    maxBytes: Number.isFinite(payload.maxBytes) ? payload.maxBytes : env.maxFileSizeBytes,
    qualityLabel: payload.qualityLabel || 'Original Quality',
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };

  const encoded = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const signature = sign(encoded, secret);
  return `${encoded}.${signature}`;
}

export function verifyDownloadToken(token, options = {}) {
  const { secret = env.sessionSecret } = options;
  if (!token || typeof token !== 'string') {
    return { valid: false, error: 'Missing download token.' };
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false, error: 'Malformed download token.' };
  }

  const [encoded, providedSig] = parts;
  const expectedSig = sign(encoded, secret);

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, error: 'Invalid download token signature.' };
  }

  try {
    const claims = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!claims.url || !claims.exp || Math.floor(Date.now() / 1000) > claims.exp) {
      return { valid: false, error: 'Download link expired. Please analyze the video again.' };
    }
    return { valid: true, claims };
  } catch {
    return { valid: false, error: 'Corrupted download token.' };
  }
}
