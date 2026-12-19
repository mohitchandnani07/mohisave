import { env, getMetaOEmbedAccessToken } from '../config/env.js';
import { safeFetch } from '../utils/httpClient.js';

export async function verifyPublicPostViaOEmbed(canonicalUrl, fetchImpl = fetch) {
  const accessToken = getMetaOEmbedAccessToken();
  if (!accessToken) {
    return {
      configured: false,
      accessible: false,
      reason: 'oembed_not_configured',
    };
  }

  const endpoint = new URL(`https://graph.facebook.com/${env.instagramGraphVersion}/instagram_oembed`);
  endpoint.searchParams.set('url', canonicalUrl);
  endpoint.searchParams.set('access_token', accessToken);
  endpoint.searchParams.set('omitscript', 'true');

  try {
    const { response } = await safeFetch(endpoint.toString(), {
      method: 'GET',
      fetchImpl,
      headers: { Accept: 'application/json' },
    });

    const data = await response.json().catch(() => ({}));

    if (response.ok && data.html) {
      return {
        configured: true,
        accessible: true,
        title: typeof data.title === 'string' ? data.title : '',
        providerName: data.provider_name || 'Instagram',
        embedHtml: data.html,
        width: Number.isFinite(data.width) ? data.width : null,
      };
    }

    const errMsg = data?.error?.message || '';
    const errCode = data?.error?.code;

    if (errCode === 10 || /permission|oembed/i.test(errMsg)) {
      return {
        configured: true,
        accessible: false,
        reason: 'oembed_permission_error',
        message: errMsg || 'Meta App does not currently have active Meta oEmbed Read permission.',
      };
    }

    return {
      configured: true,
      accessible: false,
      reason: 'private_or_unavailable',
      message:
        errMsg ||
        'This Instagram post is either private, age-restricted, deleted, or has embedding disabled by the creator.',
    };
  } catch (err) {
    return {
      configured: true,
      accessible: false,
      reason: 'network_error',
      message: err.message || 'Could not reach Meta oEmbed API.',
    };
  }
}
