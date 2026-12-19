import { env } from '../config/env.js';
import { safeFetch } from '../utils/httpClient.js';

function normalizeProviderVariants(payload) {
  const candidates = [];

  const pushCandidate = (entry, fallbackLabel = '') => {
    if (!entry) return;
    if (typeof entry === 'string' && /^https:\/\//i.test(entry)) {
      candidates.push({ url: entry, label: fallbackLabel });
      return;
    }
    if (typeof entry === 'object') {
      const url = entry.url || entry.video_url || entry.media_url || entry.download_url || entry.src;
      if (typeof url === 'string' && /^https:\/\//i.test(url)) {
        const type = String(entry.type || entry.mime || '').toLowerCase();
        if (type && !type.includes('video') && type.includes('image')) {
          return;
        }
        candidates.push({
          url,
          label: entry.label || entry.quality || fallbackLabel,
          width: Number(entry.width) || null,
          height: Number(entry.height) || null,
          thumbnailUrl: entry.thumbnail || entry.thumbnail_url || null,
        });
      }
    }
  };

  const root = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
  if (!root || typeof root !== 'object') return { title: '', thumbnailUrl: null, author: null, candidates: [] };

  const arrays = [root.medias, root.variants, root.videos, root.qualities, root.links, root.items];
  for (const list of arrays) {
    if (Array.isArray(list)) {
      list.forEach((item) => pushCandidate(item));
    }
  }

  pushCandidate(root.original_url, 'Original Quality');
  pushCandidate(root.hd_url, '1080p Full HD');
  pushCandidate(root.sd_url, '480p SD');
  pushCandidate(root.video_url, 'Original Quality');
  pushCandidate(root.media_url, 'Original Quality');
  pushCandidate(root.url, 'Original Quality');

  // Deduplicate by exact URL
  const seen = new Set();
  const unique = [];
  for (const c of candidates) {
    if (!seen.has(c.url)) {
      seen.add(c.url);
      unique.push(c);
    }
  }

  return {
    title: String(root.title || root.caption || '').trim(),
    author: root.author || root.username || root.owner?.username || null,
    thumbnailUrl: root.thumbnail || root.thumbnail_url || root.cover || unique[0]?.thumbnailUrl || null,
    candidates: unique,
  };
}

export async function fetchFromAuthorizedMediaProvider(canonicalUrl, fetchImpl = fetch) {
  if (!env.authorizedMediaApiUrl || !env.authorizedMediaApiKey) {
    return { configured: false, found: false, variants: [] };
  }

  const headers = {
    Accept: 'application/json',
    [env.authorizedMediaApiKeyHeader]: env.authorizedMediaApiKey,
  };

  if (env.authorizedMediaApiHost) {
    headers[env.authorizedMediaApiHostHeader] = env.authorizedMediaApiHost;
  }

  let targetUrl = env.authorizedMediaApiUrl;
  let body;

  if (env.authorizedMediaApiMethod === 'POST') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify({ url: canonicalUrl });
  } else {
    const u = new URL(env.authorizedMediaApiUrl);
    u.searchParams.set('url', canonicalUrl);
    targetUrl = u.toString();
  }

  const { response } = await safeFetch(targetUrl, {
    method: env.authorizedMediaApiMethod,
    headers,
    body,
    fetchImpl,
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    return {
      configured: true,
      found: false,
      status: response.status,
      error: payload?.message || payload?.error || 'Authorized media provider could not retrieve this URL.',
      variants: [],
    };
  }

  const normalized = normalizeProviderVariants(payload);
  return {
    configured: true,
    found: normalized.candidates.length > 0,
    title: normalized.title,
    author: normalized.author,
    thumbnailUrl: normalized.thumbnailUrl,
    variants: normalized.candidates,
  };
}
