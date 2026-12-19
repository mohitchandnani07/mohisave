/**
 * Pure-JS ISO BMFF / MP4 box parser for extracting real video width, height,
 * duration, and codec FourCC from the beginning/moov segment of an MP4 stream.
 * Never fabricates dimensions if the box is absent or partial.
 */

const CONTAINER_BOXES = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);
const VIDEO_CODEC_TYPES = new Set(['avc1', 'avc3', 'hvc1', 'hev1', 'vp08', 'vp09', 'av01', 'mp4v']);
const AUDIO_CODEC_TYPES = new Set(['mp4a', 'ac-3', 'ec-3', 'opus']);

function readBoxHeader(buf, offset, end) {
  if (offset + 8 > end) return null;
  let size = buf.readUInt32BE(offset);
  const type = buf.toString('ascii', offset + 4, offset + 8);
  let headerSize = 8;

  if (size === 1) {
    if (offset + 16 > end) return null;
    const bigSize = Number(buf.readBigUInt64BE(offset + 8));
    if (!Number.isSafeInteger(bigSize) || bigSize < 16) return null;
    size = bigSize;
    headerSize = 16;
  } else if (size === 0) {
    size = end - offset;
  }

  if (size < headerSize) return null;
  const boxEnd = Math.min(offset + size, end);
  const isComplete = offset + size <= end;
  return { type, headerSize, boxEnd, isComplete, fullSize: size };
}

function parseMvhd(buf, start, end, result) {
  if (start + 20 > end) return;
  const version = buf.readUInt8(start);
  if (version === 0 && start + 24 <= end) {
    const timescale = buf.readUInt32BE(start + 12);
    const duration = buf.readUInt32BE(start + 16);
    if (timescale > 0 && duration > 0) {
      result.durationSeconds = Math.round((duration / timescale) * 10) / 10;
    }
  } else if (version === 1 && start + 36 <= end) {
    const timescale = buf.readUInt32BE(start + 20);
    const duration = Number(buf.readBigUInt64BE(start + 24));
    if (timescale > 0 && duration > 0) {
      result.durationSeconds = Math.round((duration / timescale) * 10) / 10;
    }
  }
}

function parseTkhd(buf, start, end) {
  if (start + 4 > end) return null;
  const version = buf.readUInt8(start);
  const offset = version === 1 ? start + 88 : start + 76;
  if (offset + 8 > end) return null;
  const width = Math.round(buf.readUInt32BE(offset) / 65536);
  const height = Math.round(buf.readUInt32BE(offset + 4) / 65536);
  if (width > 0 && height > 0 && width <= 16384 && height <= 16384) {
    return { width, height };
  }
  return null;
}

function parseStsd(buf, start, end, result) {
  if (start + 16 > end) return;
  const entryCount = buf.readUInt32BE(start + 4);
  let pos = start + 8;
  for (let i = 0; i < entryCount && pos + 8 <= end; i += 1) {
    const entrySize = buf.readUInt32BE(pos);
    const codec = buf.toString('ascii', pos + 4, pos + 8);
    if (VIDEO_CODEC_TYPES.has(codec) && !result.videoCodec) {
      result.videoCodec = codec;
    } else if (AUDIO_CODEC_TYPES.has(codec) && !result.audioCodec) {
      result.audioCodec = codec;
    }
    if (entrySize < 8) break;
    pos += entrySize;
  }
}

function walkBoxes(buf, start, end, result, trackCtx = {}) {
  let offset = start;
  while (offset + 8 <= end) {
    const box = readBoxHeader(buf, offset, end);
    if (!box) break;

    const payloadStart = offset + box.headerSize;
    if (box.type === 'mvhd') {
      parseMvhd(buf, payloadStart, box.boxEnd, result);
    } else if (box.type === 'tkhd') {
      const dims = parseTkhd(buf, payloadStart, box.boxEnd);
      if (dims) {
        trackCtx.dims = dims;
      }
    } else if (box.type === 'hdlr') {
      if (payloadStart + 12 <= box.boxEnd) {
        trackCtx.handler = buf.toString('ascii', payloadStart + 8, payloadStart + 12);
      }
    } else if (box.type === 'stsd') {
      parseStsd(buf, payloadStart, box.boxEnd, result);
    } else if (CONTAINER_BOXES.has(box.type)) {
      const childCtx = box.type === 'trak' ? {} : trackCtx;
      walkBoxes(buf, payloadStart, box.boxEnd, result, childCtx);
      if (box.type === 'trak' && childCtx.dims) {
        // Prefer video handler tracks when handler is parsed; otherwise accept positive track dims.
        if (childCtx.handler === 'vide' || (!childCtx.handler && !result.width)) {
          result.width = childCtx.dims.width;
          result.height = childCtx.dims.height;
        }
      }
    }

    offset = box.boxEnd;
  }
}

export function parseMp4HeaderInfo(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    return null;
  }
  const result = {
    isMp4: false,
    width: null,
    height: null,
    durationSeconds: null,
    videoCodec: null,
    audioCodec: null,
  };

  // Detect ftyp or moov signature anywhere in top-level scan
  let offset = 0;
  while (offset + 8 <= buffer.length) {
    const box = readBoxHeader(buffer, offset, buffer.length);
    if (!box) break;
    if (box.type === 'ftyp' || box.type === 'moov' || box.type === 'mdat') {
      result.isMp4 = true;
    }
    if (box.type === 'moov') {
      walkBoxes(buffer, offset + box.headerSize, box.boxEnd, result);
    }
    offset = box.boxEnd;
  }

  return result.isMp4 ? result : null;
}
