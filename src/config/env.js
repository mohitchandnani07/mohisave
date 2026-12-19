import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return String(value).trim().toLowerCase() === 'true';
}

const rawSessionSecret = (process.env.SESSION_SECRET || '').trim();
const isWeakSecret =
  !rawSessionSecret ||
  rawSessionSecret.startsWith('replace-with-') ||
  rawSessionSecret.length < 32;

// Generate an unpredictable fallback secret per boot if none was configured.
const resolvedSessionSecret = isWeakSecret
  ? crypto.randomBytes(32).toString('hex')
  : rawSessionSecret;

if (isWeakSecret && process.env.NODE_ENV === 'production') {
  console.warn(
    '[MohiSave] Warning: SESSION_SECRET is missing or shorter than 32 chars. Generated a temporary boot secret; sessions will reset on restart.'
  );
}

const rootDir = process.cwd();
const maxFileSizeMb = parsePositiveInt(process.env.MAX_FILE_SIZE_MB, 250);

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  port: parsePositiveInt(process.env.PORT, 3000),
  host: process.env.HOST || '0.0.0.0',
  publicUrl: (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, ''),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean),
  sessionSecret: resolvedSessionSecret,
  rateLimitWindowMs: parsePositiveInt(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  rateLimitMaxRequests: parsePositiveInt(process.env.RATE_LIMIT_MAX_REQUESTS, 100),
  analyzeRateLimitMax: parsePositiveInt(process.env.ANALYZE_RATE_LIMIT_MAX, 25),
  downloadRateLimitMax: parsePositiveInt(process.env.DOWNLOAD_RATE_LIMIT_MAX, 30),
  maxFileSizeMb,
  maxFileSizeBytes: maxFileSizeMb * 1024 * 1024,
  downloadTokenTtlSeconds: parsePositiveInt(process.env.DOWNLOAD_TOKEN_TTL_SECONDS, 1200),
  upstreamTimeoutMs: parsePositiveInt(process.env.UPSTREAM_TIMEOUT_MS, 15000),
  tempDir: path.resolve(rootDir, process.env.TEMP_DIR || './tmp/mohisave'),
  tempFileTtlMs: parsePositiveInt(process.env.TEMP_FILE_TTL_MS, 30 * 60 * 1000),
  tempCleanupIntervalMs: parsePositiveInt(process.env.TEMP_CLEANUP_INTERVAL_MS, 5 * 60 * 1000),

  // Authorized Instagram API with Instagram Login
  instagramAppId: (process.env.INSTAGRAM_APP_ID || '').trim(),
  instagramAppSecret: (process.env.INSTAGRAM_APP_SECRET || '').trim(),
  instagramRedirectUri: (process.env.INSTAGRAM_REDIRECT_URI || '').trim(),
  instagramGraphVersion: (process.env.INSTAGRAM_GRAPH_VERSION || 'v22.0').trim(),

  // Official Meta oEmbed Read API
  metaOEmbedToken: (process.env.META_OEMBED_TOKEN || '').trim(),
  metaAppId: (process.env.META_APP_ID || '').trim(),
  metaAppSecret: (process.env.META_APP_SECRET || '').trim(),
  metaClientToken: (process.env.META_CLIENT_TOKEN || '').trim(),

  // Optional Licensed / Authorized Media API Provider
  authorizedMediaApiUrl: (process.env.AUTHORIZED_MEDIA_API_URL || '').trim(),
  authorizedMediaApiMethod: ((process.env.AUTHORIZED_MEDIA_API_METHOD || 'GET').trim().toUpperCase() === 'POST'
    ? 'POST'
    : 'GET'),
  authorizedMediaApiKey: (process.env.AUTHORIZED_MEDIA_API_KEY || '').trim(),
  authorizedMediaApiKeyHeader: (process.env.AUTHORIZED_MEDIA_API_KEY_HEADER || 'x-api-key').trim(),
  authorizedMediaApiHost: (process.env.AUTHORIZED_MEDIA_API_HOST || '').trim(),
  authorizedMediaApiHostHeader: (process.env.AUTHORIZED_MEDIA_API_HOST_HEADER || 'x-api-host').trim(),

  allowUserGraphToken: parseBoolean(process.env.ALLOW_USER_GRAPH_TOKEN, true),
  contactWebhookUrl: (process.env.CONTACT_WEBHOOK_URL || '').trim(),
};

export function getPublicBaseUrl(req) {
  if (env.publicUrl) {
    return env.publicUrl;
  }
  if (req) {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const proto = forwardedProto || req.protocol || 'http';
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const host = forwardedHost || req.get('host');
    if (host) {
      return `${proto}://${host}`;
    }
  }
  return `http://localhost:${env.port}`;
}

export function getInstagramRedirectUri(req) {
  if (env.instagramRedirectUri) {
    return env.instagramRedirectUri;
  }
  return `${getPublicBaseUrl(req)}/api/auth/instagram/callback`;
}

export function getMetaOEmbedAccessToken() {
  if (env.metaOEmbedToken) {
    return env.metaOEmbedToken;
  }
  if (env.metaAppId && env.metaClientToken) {
    return `${env.metaAppId}|${env.metaClientToken}`;
  }
  if (env.metaAppId && env.metaAppSecret) {
    return `${env.metaAppId}|${env.metaAppSecret}`;
  }
  return '';
}

export function getCapabilities() {
  const instagramOAuth = Boolean(env.instagramAppId && env.instagramAppSecret);
  const metaOEmbed = Boolean(getMetaOEmbedAccessToken());
  const authorizedMediaApi = Boolean(env.authorizedMediaApiUrl && env.authorizedMediaApiKey);
  return {
    instagramOAuth,
    metaOEmbed,
    authorizedMediaApi,
    userGraphToken: env.allowUserGraphToken,
    hasAnyDownloadSource: instagramOAuth || authorizedMediaApi || env.allowUserGraphToken,
    maxFileSizeMb: env.maxFileSizeMb,
  };
}
