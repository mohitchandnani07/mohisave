import { env } from '../config/env.js';
import { safeFetch } from '../utils/httpClient.js';
import { parseInstagramUrl } from './instagramUrlService.js';

export function buildInstagramAuthUrl(redirectUri, state) {
  const url = new URL('https://www.instagram.com/oauth/authorize');
  url.searchParams.set('enable_fb_login', '0');
  url.searchParams.set('force_authentication', '1');
  url.searchParams.set('client_id', env.instagramAppId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'instagram_business_basic');
  url.searchParams.set('state', state);
  return url.toString();
}

export async function exchangeCodeForToken(code, redirectUri, fetchImpl = fetch) {
  const body = new URLSearchParams({
    client_id: env.instagramAppId,
    client_secret: env.instagramAppSecret,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    code,
  });

  const { response } = await safeFetch('https://graph.instagram.com/oauth/access_token', {
    method: 'POST',
    fetchImpl,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const shortPayload = await response.json().catch(() => ({}));
  if (!response.ok || !shortPayload.access_token) {
    const detail = shortPayload?.error_message || shortPayload?.error?.message || 'Failed to exchange Instagram authorization code.';
    throw new Error(detail);
  }

  let accessToken = shortPayload.access_token;
  let expiresInSeconds = 3600;

  // Attempt upgrade to 60-day long-lived token
  try {
    const longUrl = new URL('https://graph.instagram.com/access_token');
    longUrl.searchParams.set('grant_type', 'ig_exchange_token');
    longUrl.searchParams.set('client_secret', env.instagramAppSecret);
    longUrl.searchParams.set('access_token', accessToken);

    const { response: longRes } = await safeFetch(longUrl.toString(), { method: 'GET', fetchImpl });
    const longPayload = await longRes.json().catch(() => ({}));
    if (longRes.ok && longPayload.access_token) {
      accessToken = longPayload.access_token;
      expiresInSeconds = Number(longPayload.expires_in) || 60 * 24 * 3600;
    }
  } catch {
    // Keep short-lived token if long-lived exchange isn't applicable
  }

  return {
    accessToken,
    userId: shortPayload.user_id ? String(shortPayload.user_id) : null,
    expiresAt: Date.now() + expiresInSeconds * 1000,
  };
}

export async function fetchInstagramProfile(accessToken, fetchImpl = fetch) {
  const url = new URL(`https://graph.instagram.com/${env.instagramGraphVersion}/me`);
  url.searchParams.set('fields', 'user_id,username,account_type');
  url.searchParams.set('access_token', accessToken);

  const { response } = await safeFetch(url.toString(), { method: 'GET', fetchImpl });
  const data = await response.json().catch(() => ({}));

  if (!response.ok || data.error) {
    const message =
      data?.error?.message || 'Unable to verify Instagram access token. Please reconnect your account.';
    const err = new Error(message);
    err.status = response.status === 401 || response.status === 400 ? 401 : 502;
    throw err;
  }

  return {
    userId: String(data.user_id || data.id || ''),
    username: data.username || 'instagram_user',
    accountType: data.account_type || 'PROFESSIONAL',
  };
}

export async function fetchUserVideoMedia(accessToken, limit = 24, fetchImpl = fetch) {
  const url = new URL(`https://graph.instagram.com/${env.instagramGraphVersion}/me/media`);
  url.searchParams.set(
    'fields',
    'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,username'
  );
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('access_token', accessToken);

  const { response } = await safeFetch(url.toString(), { method: 'GET', fetchImpl });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok || payload.error) {
    throw new Error(payload?.error?.message || 'Could not retrieve media from Instagram Graph API.');
  }

  const items = Array.isArray(payload.data) ? payload.data : [];
  return {
    items: items.map((item) => ({
      id: item.id,
      caption: item.caption || '',
      mediaType: item.media_type,
      mediaProductType: item.media_product_type || item.media_type,
      mediaUrl: item.media_url || null,
      thumbnailUrl: item.thumbnail_url || (item.media_type === 'IMAGE' ? item.media_url : null),
      permalink: item.permalink || '',
      timestamp: item.timestamp || null,
      username: item.username || null,
      shortcode: parseInstagramUrl(item.permalink || '')?.shortcode || null,
    })),
    nextCursorUrl: payload?.paging?.next || null,
  };
}

export async function findAuthorizedUserMediaByShortcode(accessToken, shortcode, fetchImpl = fetch) {
  let nextUrl = (() => {
    const u = new URL(`https://graph.instagram.com/${env.instagramGraphVersion}/me/media`);
    u.searchParams.set(
      'fields',
      'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,username'
    );
    u.searchParams.set('limit', '50');
    u.searchParams.set('access_token', accessToken);
    return u.toString();
  })();

  for (let page = 0; page < 3 && nextUrl; page += 1) {
    const { response } = await safeFetch(nextUrl, { method: 'GET', fetchImpl });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok || payload.error) {
      throw new Error(payload?.error?.message || 'Instagram Graph API lookup failed.');
    }

    const items = Array.isArray(payload.data) ? payload.data : [];
    for (const item of items) {
      const parsed = parseInstagramUrl(item.permalink || '');
      if (parsed?.shortcode && parsed.shortcode === shortcode) {
        let videoVariants = [];

        if (item.media_type === 'VIDEO' && item.media_url) {
          videoVariants.push({
            url: item.media_url,
            label: 'Original Quality',
            thumbnailUrl: item.thumbnail_url || null,
          });
        } else if (item.media_type === 'CAROUSEL_ALBUM') {
          const childUrl = new URL(
            `https://graph.instagram.com/${env.instagramGraphVersion}/${item.id}/children`
          );
          childUrl.searchParams.set('fields', 'id,media_type,media_url,thumbnail_url');
          childUrl.searchParams.set('access_token', accessToken);

          const { response: childRes } = await safeFetch(childUrl.toString(), {
            method: 'GET',
            fetchImpl,
          });
          const childData = await childRes.json().catch(() => ({}));
          const children = Array.isArray(childData.data) ? childData.data : [];
          children
            .filter((c) => c.media_type === 'VIDEO' && c.media_url)
            .forEach((c, idx) => {
              videoVariants.push({
                url: c.media_url,
                label: children.length > 1 ? `Clip ${idx + 1} (Original Quality)` : 'Original Quality',
                thumbnailUrl: c.thumbnail_url || null,
              });
            });
        }

        return {
          found: true,
          item: {
            id: item.id,
            caption: item.caption || '',
            mediaType: item.media_type,
            mediaProductType: item.media_product_type || item.media_type,
            permalink: item.permalink,
            timestamp: item.timestamp || null,
            username: item.username || null,
            thumbnailUrl: item.thumbnail_url || videoVariants[0]?.thumbnailUrl || null,
          },
          videoVariants,
        };
      }
    }

    nextUrl = payload?.paging?.next || null;
  }

  return { found: false };
}
