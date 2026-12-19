import crypto from 'node:crypto';
import { env } from '../config/env.js';

const SESSION_COOKIE_NAME = 'mohisave_session';
const OAUTH_STATE_COOKIE_NAME = 'mohisave_oauth_state';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const STATE_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes

function deriveKey(purpose) {
  return crypto.createHash('sha256').update(`${env.sessionSecret}:${purpose}`).digest();
}

export function encryptPayload(data, purpose = 'session') {
  const key = deriveKey(purpose);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join('.');
}

export function decryptPayload(token, purpose = 'session') {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const [ivB64, tagB64, dataB64] = parts;
    const key = deriveKey(purpose);
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivB64, 'base64url')
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64url')),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString('utf8'));
  } catch {
    return null;
  }
}

function isRequestSecure(req) {
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim();
  return Boolean(req?.secure || proto === 'https' || env.publicUrl.startsWith('https://'));
}

export function setInstagramSession(res, req, sessionData) {
  const payload = {
    ...sessionData,
    createdAt: Date.now(),
  };
  const encoded = encryptPayload(payload, 'session');
  res.cookie(SESSION_COOKIE_NAME, encoded, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isRequestSecure(req),
    maxAge: SESSION_MAX_AGE_MS,
    path: '/',
  });
}

export function getInstagramSession(req) {
  const raw = req?.cookies?.[SESSION_COOKIE_NAME];
  if (!raw) return null;
  const session = decryptPayload(raw, 'session');
  if (!session || !session.accessToken) return null;
  if (session.expiresAt && Date.now() > session.expiresAt) return null;
  return session;
}

export function clearInstagramSession(res, req) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isRequestSecure(req),
    path: '/',
  });
}

export function setOAuthStateCookie(res, req, state) {
  const encoded = encryptPayload({ state, exp: Date.now() + STATE_MAX_AGE_MS }, 'oauth_state');
  res.cookie(OAUTH_STATE_COOKIE_NAME, encoded, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isRequestSecure(req),
    maxAge: STATE_MAX_AGE_MS,
    path: '/',
  });
}

export function verifyOAuthStateCookie(req, res, receivedState) {
  const raw = req?.cookies?.[OAUTH_STATE_COOKIE_NAME];
  res.clearCookie(OAUTH_STATE_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isRequestSecure(req),
    path: '/',
  });
  if (!raw || !receivedState) return false;
  const parsed = decryptPayload(raw, 'oauth_state');
  if (!parsed || !parsed.state || Date.now() > parsed.exp) return false;
  const a = Buffer.from(parsed.state);
  const b = Buffer.from(String(receivedState));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
