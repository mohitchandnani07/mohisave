import { env } from '../config/env.js';
import { safeFetch } from '../utils/httpClient.js';
import { parseMp4HeaderInfo } from '../utils/mp4Metadata.js';

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 1 : 2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const rounded = Math.round(seconds);
  const hrs = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function describeAspectRatio(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  const ratio = width / height;
  if (Math.abs(ratio - 9 / 16) < 0.06) return '9:16 Vertical';
  if (Math.abs(ratio - 16 / 9) < 0.08) return '16:9 Widescreen';
  if (Math.abs(ratio - 1) < 0.05) return '1:1 Square';
  if (Math.abs(ratio - 4 / 5) < 0.05) return '4:5 Portrait';
  return width > height ? 'Landscape' : 'Portrait';
}

export function friendlyCodecName(fourcc) {
  if (!fourcc) return null;
  const code = String(fourcc).toLowerCase();
  if (code === 'avc1' || code === 'avc3') return 'H.264';
  if (code === 'hvc1' || code === 'hev1') return 'HEVC (H.265)';
  if (code === 'av01') return 'AV1';
  if (code === 'vp09') return 'VP9';
  if (code === 'mp4a') return 'AAC';
  return fourcc.toUpperCase();
}

export function inferExtension(contentType = '', url = '') {
  const mime = String(contentType).split(';')[0].trim().toLowerCase();
  if (mime === 'video/mp4') return 'mp4';
  if (mime === 'video/webm') return 'webm';
  if (mime === 'video/quicktime') return 'mov';
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  const cleanPath = String(url).split('?')[0].toLowerCase();
  if (cleanPath.endsWith('.mp4')) return 'mp4';
  if (cleanPath.endsWith('.webm')) return 'webm';
  if (cleanPath.endsWith('.mov')) return 'mov';
  if (cleanPath.endsWith('.jpg') || cleanPath.endsWith('.jpeg')) return 'jpg';
  if (cleanPath.endsWith('.png')) return 'png';
  return 'mp4';
}

export function classifyQualityVariant(variant, isHighest = false) {
  const height = Number(variant.height) || 0;
  const width = Number(variant.width) || 0;
  const shortSide = width && height ? Math.min(width, height) : height;
  const rawLabel = String(variant.label || '').trim();

  let label = rawLabel;
  if (isHighest && (!rawLabel || /original|source/i.test(rawLabel))) {
    label = 'Original Quality';
  } else if (!label) {
    if (shortSide >= 1050) label = '1080p Full HD';
    else if (shortSide >= 700) label = '720p HD';
    else if (shortSide >= 460) label = '480p SD';
    else if (shortSide >= 320) label = '360p';
    else label = isHighest ? 'Original Quality' : 'Standard Quality';
  }

  let resolution = 'Original';
  if (width > 0 && height > 0) {
    resolution = `${width}×${height}`;
  } else if (shortSide > 0) {
    resolution = `${shortSide}p`;
  }

  return { label, resolution };
}

async function fetchByteRange(url, start, end, options) {
  const { allowLocalTest, fetchImpl } = options;
  const result = await safeFetch(url, {
    method: 'GET',
    allowLocalTest,
    fetchImpl,
    headers: { Range: `bytes=${start}-${end}` },
  });

  if (!result.response.ok && result.response.status !== 206) {
    return null;
  }

  const reader = result.response.body?.getReader();
  const maxBytes = end - start + 1;
  const chunks = [];
  let totalRead = 0;

  if (reader) {
    while (totalRead < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(Buffer.from(value));
      totalRead += value.byteLength;
    }
    await reader.cancel().catch(() => {});
  }

  return {
    response: result.response,
    finalUrl: result.finalUrl,
    buffer: chunks.length > 0 ? Buffer.concat(chunks) : Buffer.alloc(0),
  };
}

export async function probeMediaResource(mediaUrl, options = {}) {
  const {
    allowLocalTest = false,
    fetchImpl = fetch,
    inspectMp4Header = true,
    knownWidth = null,
    knownHeight = null,
  } = options;

  let contentLength = null;
  let contentType = 'video/mp4';
  let acceptRanges = false;
  let finalUrl = mediaUrl;
  let reachable = false;

  try {
    const headResult = await safeFetch(mediaUrl, {
      method: 'HEAD',
      allowLocalTest,
      fetchImpl,
      headers: { Accept: '*/*' },
    });
    finalUrl = headResult.finalUrl;

    if (headResult.response.ok) {
      reachable = true;
      const lenHeader = headResult.response.headers.get('content-length');
      const parsedLen = lenHeader ? Number.parseInt(lenHeader, 10) : NaN;
      if (Number.isFinite(parsedLen) && parsedLen > 0) {
        contentLength = parsedLen;
      }
      const ct = headResult.response.headers.get('content-type');
      if (ct) contentType = ct.split(';')[0].trim();
      const ranges = headResult.response.headers.get('accept-ranges');
      if (ranges && ranges.toLowerCase().includes('bytes')) {
        acceptRanges = true;
      }
    }
  } catch {
    // Some signed CDN URLs reject HEAD; fall back to tiny Range GET below.
  }

  let mp4Info = null;
  const needsMp4Probe =
    inspectMp4Header &&
    contentType.includes('mp4') &&
    (!knownWidth || !knownHeight || !reachable);

  if (needsMp4Probe) {
    try {
      const headChunk = await fetchByteRange(finalUrl, 0, 65535, { allowLocalTest, fetchImpl });
      if (headChunk) {
        reachable = true;
        finalUrl = headChunk.finalUrl;
        const ct = headChunk.response.headers.get('content-type');
        if (ct) contentType = ct.split(';')[0].trim();

        const contentRange = headChunk.response.headers.get('content-range');
        if (contentRange) {
          acceptRanges = true;
          const totalMatch = contentRange.match(/\/(\d+)$/);
          if (totalMatch) {
            const total = Number.parseInt(totalMatch[1], 10);
            if (Number.isFinite(total) && total > 0) contentLength = total;
          }
        } else if (!contentLength) {
          const lenHeader = headChunk.response.headers.get('content-length');
          const parsedLen = lenHeader ? Number.parseInt(lenHeader, 10) : NaN;
          if (Number.isFinite(parsedLen) && parsedLen > 0) contentLength = parsedLen;
        }

        if (headChunk.buffer.length > 0) {
          mp4Info = parseMp4HeaderInfo(headChunk.buffer);
        }

        // If moov atom sits at the tail of the MP4 file, probe the last 64 KB safely
        if ((!mp4Info || !mp4Info.width) && acceptRanges && contentLength && contentLength > 65536) {
          const tailStart = Math.max(0, contentLength - 65536);
          const tailChunk = await fetchByteRange(finalUrl, tailStart, contentLength - 1, {
            allowLocalTest,
            fetchImpl,
          });
          if (tailChunk && tailChunk.buffer.length > 0) {
            const tailParsed = parseMp4HeaderInfo(tailChunk.buffer);
            if (tailParsed && (tailParsed.width || tailParsed.durationSeconds)) {
              mp4Info = tailParsed;
            }
          }
        }
      }
    } catch {
      // Non-fatal: retain verified HEAD metadata
    }
  }

  const exceedsMaxFileSize =
    Number.isFinite(contentLength) && contentLength > env.maxFileSizeBytes;

  const width = knownWidth || mp4Info?.width || null;
  const height = knownHeight || mp4Info?.height || null;
  const durationSeconds = mp4Info?.durationSeconds || null;

  return {
    reachable,
    finalUrl,
    contentType,
    extension: inferExtension(contentType, finalUrl),
    contentLength,
    formattedSize: formatBytes(contentLength),
    acceptRanges,
    exceedsMaxFileSize,
    width,
    height,
    aspectRatioLabel: describeAspectRatio(width, height),
    durationSeconds,
    formattedDuration: formatDuration(durationSeconds),
    videoCodec: friendlyCodecName(mp4Info?.videoCodec),
    audioCodec: friendlyCodecName(mp4Info?.audioCodec),
  };
}
