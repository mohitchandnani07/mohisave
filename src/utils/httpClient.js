import net from 'node:net';
import dns from 'node:dns/promises';
import { env } from '../config/env.js';

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast/reserved
  return false;
}

function isPrivateIpv6(ip) {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true; // link-local
  }
  if (normalized.startsWith('::ffff:')) {
    return isPrivateIpv4(normalized.slice(7));
  }
  return false;
}

export function isBlockedIpAddress(ip) {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateIpv4(ip);
  if (family === 6) return isPrivateIpv6(ip);
  return false;
}

export async function assertSafeExternalUrl(rawUrl, options = {}) {
  const { allowLocalTest = false } = options;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid external URL');
  }

  const allowedProtocols = allowLocalTest ? ['https:', 'http:'] : ['https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new Error(`Disallowed URL protocol: ${parsed.protocol}`);
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!allowLocalTest) {
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal')
    ) {
      throw new Error('Local or internal hostnames are not permitted');
    }

    if (net.isIP(hostname) && isBlockedIpAddress(hostname)) {
      throw new Error('Private or reserved IP targets are not permitted');
    }

    // Resolve DNS to prevent DNS-rebinding or private IP resolution.
    if (!net.isIP(hostname)) {
      try {
        const records = await dns.lookup(hostname, { all: true, verbatim: true });
        if (!records.length || records.some((r) => isBlockedIpAddress(r.address))) {
          throw new Error('Resolved host points to a private or reserved network');
        }
      } catch (err) {
        if (err.message.includes('private or reserved')) {
          throw err;
        }
        throw new Error(`Unable to resolve host safely: ${hostname}`);
      }
    }
  }

  return parsed;
}

export async function safeFetch(rawUrl, options = {}) {
  const {
    timeoutMs = env.upstreamTimeoutMs,
    maxRedirects = 5,
    allowLocalTest = false,
    fetchImpl = fetch,
    ...fetchOptions
  } = options;

  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    await assertSafeExternalUrl(currentUrl, { allowLocalTest });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response;
    try {
      response = await fetchImpl(currentUrl, {
        ...fetchOptions,
        redirect: 'manual',
        signal: fetchOptions.signal || controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      const nextLocation = response.headers.get('location');
      currentUrl = new URL(nextLocation, currentUrl).toString();
      continue;
    }

    return { response, finalUrl: currentUrl };
  }

  throw new Error('Too many redirects from upstream server');
}
