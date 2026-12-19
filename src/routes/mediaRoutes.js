import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { env, getCapabilities } from '../config/env.js';
import { analyzeLimiter, downloadLimiter } from '../middleware/rateLimiter.js';
import { parseInstagramUrl } from '../services/instagramUrlService.js';
import { findAuthorizedUserMediaByShortcode } from '../services/instagramOAuthService.js';
import { verifyPublicPostViaOEmbed } from '../services/metaOEmbedService.js';
import { fetchFromAuthorizedMediaProvider } from '../services/authorizedProviderService.js';
import {
  classifyQualityVariant,
  formatBytes,
  probeMediaResource,
} from '../services/mediaProbeService.js';
import {
  createDownloadToken,
  sanitizeDownloadFilename,
  verifyDownloadToken,
} from '../services/downloadTokenService.js';
import { assertSafeExternalUrl, safeFetch } from '../utils/httpClient.js';
import { getInstagramSession } from '../utils/sessionCookie.js';

function createByteLimitTransform(maxBytes) {
  let transferred = 0;
  return new Transform({
    transform(chunk, _encoding, callback) {
      transferred += chunk.length;
      if (transferred > maxBytes) {
        callback(new Error(`Stream exceeded maximum allowed size of ${env.maxFileSizeMb} MB`));
        return;
      }
      callback(null, chunk);
    },
  });
}

async function buildVerifiedQualities(rawVariants, baseName, options = {}) {
  const { allowLocalTest = false, fetchImpl = fetch } = options;
  const probed = [];

  for (const variant of rawVariants) {
    try {
      await assertSafeExternalUrl(variant.url, { allowLocalTest });
      const info = await probeMediaResource(variant.url, {
        allowLocalTest,
        fetchImpl,
        knownWidth: variant.width || null,
        knownHeight: variant.height || null,
      });

      if (!info.reachable || info.exceedsMaxFileSize) {
        continue;
      }

      // Only expose valid media assets (primarily video/mp4 or video/*)
      if (!info.contentType.startsWith('video/') && info.contentType !== 'application/octet-stream') {
        continue;
      }

      probed.push({ variant, info });
    } catch {
      // Skip unsafe or unreachable candidate URLs
    }
  }

  // Sort by highest resolution / largest known byte size first
  probed.sort((a, b) => {
    const scoreA = (a.info.height || 0) * 1000000 + (a.info.contentLength || 0);
    const scoreB = (b.info.height || 0) * 1000000 + (b.info.contentLength || 0);
    return scoreB - scoreA;
  });

  return probed.map(({ variant, info }, index) => {
    const { label, resolution } = classifyQualityVariant(
      {
        label: variant.label,
        width: info.width,
        height: info.height,
      },
      index === 0
    );

    const safeExt = info.extension || 'mp4';
    const filename = sanitizeDownloadFilename(
      `${baseName}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      safeExt
    );

    const token = createDownloadToken({
      url: info.finalUrl,
      filename,
      ext: safeExt,
      contentType: info.contentType,
      expectedBytes: info.contentLength,
      maxBytes: env.maxFileSizeBytes,
      qualityLabel: label,
    });

    return {
      id: `q-${index}`,
      label,
      resolution,
      width: info.width,
      height: info.height,
      aspectRatioLabel: info.aspectRatioLabel,
      format: safeExt.toUpperCase(),
      mimeType: info.contentType,
      sizeBytes: info.contentLength,
      formattedSize: info.formattedSize || 'Unknown size',
      supportsResume: Boolean(info.acceptRanges),
      durationSeconds: info.durationSeconds,
      formattedDuration: info.formattedDuration,
      videoCodec: info.videoCodec,
      audioCodec: info.audioCodec,
      filename,
      downloadUrl: `/api/download?token=${encodeURIComponent(token)}`,
      previewUrl: `/api/download?token=${encodeURIComponent(token)}&disposition=inline`,
    };
  });
}

function buildThumbnailProxyUrl(rawThumbUrl, shortcode) {
  if (!rawThumbUrl || !/^https:\/\//i.test(rawThumbUrl)) return null;
  const thumbToken = createDownloadToken({
    url: rawThumbUrl,
    filename: `mohisave-thumb-${shortcode}.jpg`,
    ext: 'jpg',
    contentType: 'image/jpeg',
    maxBytes: 10 * 1024 * 1024,
    qualityLabel: 'Thumbnail',
  });
  return `/api/thumbnail?token=${encodeURIComponent(thumbToken)}`;
}

export function createMediaRouter({ fetchImpl = fetch, allowLocalTest = false } = {}) {
  const router = Router();

  router.post('/analyze', analyzeLimiter, async (req, res, next) => {
    try {
      const rawUrl = req.body?.url;
      const parsed = parseInstagramUrl(rawUrl);

      if (!parsed.valid) {
        return res.status(400).json({
          ok: false,
          code: 'INVALID_INSTAGRAM_URL',
          message: parsed.error,
        });
      }

      const session = getInstagramSession(req);
      const capabilities = getCapabilities();

      // 1. Check user's own connected Instagram account via Official Graph API
      if (session?.accessToken && !parsed.isStory) {
        try {
          const ownMedia = await findAuthorizedUserMediaByShortcode(
            session.accessToken,
            parsed.shortcode,
            fetchImpl
          );

          if (ownMedia.found && ownMedia.videoVariants.length > 0) {
            const baseName = `mohisave-${ownMedia.item.username || 'instagram'}-${parsed.shortcode}`;
            const qualities = await buildVerifiedQualities(ownMedia.videoVariants, baseName, {
              allowLocalTest,
              fetchImpl,
            });

            if (qualities.length > 0) {
              return res.json({
                ok: true,
                status: 'authorized_download',
                source: 'instagram_oauth',
                sourceLabel: 'Authorized Instagram Account (Graph API)',
                media: {
                  canonicalUrl: parsed.canonicalUrl,
                  shortcode: parsed.shortcode,
                  kind: parsed.kind,
                  title: ownMedia.item.caption || `Instagram ${parsed.kind} by @${ownMedia.item.username || session.username}`,
                  author: ownMedia.item.username || session.username,
                  timestamp: ownMedia.item.timestamp,
                  thumbnailUrl: buildThumbnailProxyUrl(ownMedia.item.thumbnailUrl, parsed.shortcode),
                  previewVideoUrl: qualities[0].previewUrl,
                  durationSeconds: qualities[0].durationSeconds,
                  formattedDuration: qualities[0].formattedDuration,
                  aspectRatioLabel: qualities[0].aspectRatioLabel,
                  previewAllowed: true,
                },
                qualities,
              });
            }
          }
        } catch (err) {
          // If token expired/revoked, fall through cleanly or inform user
          console.warn('[MohiSave Graph Lookup]', err.message);
        }
      }

      // 2. Check configured Licensed / Authorized Media API Provider
      if (capabilities.authorizedMediaApi) {
        const providerResult = await fetchFromAuthorizedMediaProvider(parsed.canonicalUrl, fetchImpl);
        if (providerResult.found && providerResult.variants.length > 0) {
          const baseName = `mohisave-${providerResult.author || 'instagram'}-${parsed.shortcode}`;
          const qualities = await buildVerifiedQualities(providerResult.variants, baseName, {
            allowLocalTest,
            fetchImpl,
          });

          if (qualities.length > 0) {
            return res.json({
              ok: true,
              status: 'authorized_download',
              source: 'authorized_provider',
              sourceLabel: 'Authorized Media API',
              media: {
                canonicalUrl: parsed.canonicalUrl,
                shortcode: parsed.shortcode,
                kind: parsed.kind,
                title: providerResult.title || `Instagram ${parsed.kind} (${parsed.shortcode})`,
                author: providerResult.author,
                thumbnailUrl: buildThumbnailProxyUrl(providerResult.thumbnailUrl, parsed.shortcode),
                previewVideoUrl: qualities[0].previewUrl,
                durationSeconds: qualities[0].durationSeconds,
                formattedDuration: qualities[0].formattedDuration,
                aspectRatioLabel: qualities[0].aspectRatioLabel,
                previewAllowed: true,
              },
              qualities,
            });
          }
        }
      }

      // 3. Check Official Meta oEmbed Read API for public embed verification & permitted preview
      if (!parsed.isStory && capabilities.metaOEmbed) {
        const oembed = await verifyPublicPostViaOEmbed(parsed.canonicalUrl, fetchImpl);

        if (oembed.accessible) {
          return res.json({
            ok: true,
            status: 'preview_only',
            source: 'meta_oembed',
            sourceLabel: 'Official Meta oEmbed Read API',
            media: {
              canonicalUrl: parsed.canonicalUrl,
              shortcode: parsed.shortcode,
              kind: parsed.kind,
              title: oembed.title || `Public Instagram ${parsed.kind}`,
              author: parsed.ownerHint || null,
              embedHtml: oembed.embedHtml,
              previewAllowed: true,
            },
            qualities: [],
            notice:
              'Official Meta oEmbed confirmed this post is publicly embeddable. Raw MP4 downloads are only enabled for videos you own (connect your Instagram Creator/Business account above) or when a licensed media provider is configured.',
          });
        }

        if (oembed.reason === 'private_or_unavailable') {
          return res.status(403).json({
            ok: false,
            code: 'PRIVATE_OR_UNAVAILABLE',
            message: oembed.message,
          });
        }
      }

      // 4. Honest response when no authorized download source exists for this URL
      return res.json({
        ok: true,
        status: 'authorization_required',
        source: 'none',
        media: {
          canonicalUrl: parsed.canonicalUrl,
          shortcode: parsed.shortcode,
          kind: parsed.kind,
          isStory: parsed.isStory,
          previewAllowed: false,
        },
        qualities: [],
        capabilities,
        notice: parsed.isStory
          ? 'Instagram Stories require direct account authorization and cannot be accessed publicly without permission.'
          : session
            ? 'This Instagram URL was not found in your connected account media, and no third-party authorized media provider is configured. MohiSave only downloads videos you own or have authorized access to.'
            : 'No authorized download source is currently available for this link. Connect your own Instagram Professional account (Official Instagram Login) to save your Reels & videos, or configure Meta oEmbed / an authorized media provider in server settings.',
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/download', downloadLimiter, async (req, res, next) => {
    try {
      const verification = verifyDownloadToken(String(req.query.token || ''));
      if (!verification.valid) {
        return res.status(400).json({
          ok: false,
          code: 'INVALID_DOWNLOAD_TOKEN',
          message: verification.error,
        });
      }

      const { claims } = verification;
      const disposition = req.query.disposition === 'inline' ? 'inline' : 'attachment';

      await assertSafeExternalUrl(claims.url, { allowLocalTest });

      const upstreamHeaders = { Accept: '*/*' };
      const clientRange = req.headers.range;
      if (typeof clientRange === 'string' && /^bytes=\d+-\d*$/.test(clientRange.trim())) {
        upstreamHeaders.Range = clientRange.trim();
      }

      const { response: upstreamRes } = await safeFetch(claims.url, {
        method: 'GET',
        headers: upstreamHeaders,
        allowLocalTest,
        fetchImpl,
      });

      if (!upstreamRes.ok && upstreamRes.status !== 206) {
        return res.status(502).json({
          ok: false,
          code: 'UPSTREAM_MEDIA_UNAVAILABLE',
          message: 'The authorized media source could not serve this video right now.',
        });
      }

      const lenHeader = upstreamRes.headers.get('content-length');
      const contentLength = lenHeader ? Number.parseInt(lenHeader, 10) : null;
      if (Number.isFinite(contentLength) && contentLength > claims.maxBytes) {
        await upstreamRes.body?.cancel().catch(() => {});
        return res.status(413).json({
          ok: false,
          code: 'FILE_TOO_LARGE',
          message: `File exceeds MohiSave maximum allowed limit of ${env.maxFileSizeMb} MB (${formatBytes(contentLength)}).`,
        });
      }

      const upstreamType = upstreamRes.headers.get('content-type') || claims.contentType || 'video/mp4';
      const acceptRanges = upstreamRes.headers.get('accept-ranges') || 'bytes';
      const contentRange = upstreamRes.headers.get('content-range');

      res.status(upstreamRes.status === 206 ? 206 : 200);
      res.setHeader('Content-Type', upstreamType);
      res.setHeader('Accept-Ranges', acceptRanges);
      res.setHeader('Content-Disposition', `${disposition}; filename="${claims.filename}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (contentRange) {
        res.setHeader('Content-Range', contentRange);
      }
      if (Number.isFinite(contentLength) && contentLength > 0) {
        res.setHeader('Content-Length', String(contentLength));
      }

      if (!upstreamRes.body) {
        return res.end();
      }

      const nodeStream = Readable.fromWeb(upstreamRes.body);
      const limiterStream = createByteLimitTransform(claims.maxBytes);

      req.on('close', () => {
        if (!res.writableEnded) {
          nodeStream.destroy();
        }
      });

      await pipeline(nodeStream, limiterStream, res);
      return undefined;
    } catch (err) {
      if (err.code === 'ERR_STREAM_PREMATURE_CLOSE') {
        return undefined;
      }
      return next(err);
    }
  });

  router.get('/thumbnail', async (req, res, next) => {
    try {
      const verification = verifyDownloadToken(String(req.query.token || ''));
      if (!verification.valid) {
        return res.status(400).end();
      }

      const { claims } = verification;
      await assertSafeExternalUrl(claims.url, { allowLocalTest });

      const { response: upstreamRes } = await safeFetch(claims.url, {
        method: 'GET',
        allowLocalTest,
        fetchImpl,
      });

      if (!upstreamRes.ok || !upstreamRes.body) {
        return res.status(404).end();
      }

      const ct = upstreamRes.headers.get('content-type') || 'image/jpeg';
      if (!ct.toLowerCase().startsWith('image/')) {
        await upstreamRes.body.cancel().catch(() => {});
        return res.status(415).end();
      }

      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'public, max-age=600');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const nodeStream = Readable.fromWeb(upstreamRes.body);
      const limiterStream = createByteLimitTransform(claims.maxBytes || 10 * 1024 * 1024);
      await pipeline(nodeStream, limiterStream, res);
      return undefined;
    } catch (err) {
      if (err.code === 'ERR_STREAM_PREMATURE_CLOSE') {
        return undefined;
      }
      return next(err);
    }
  });

  return router;
}
