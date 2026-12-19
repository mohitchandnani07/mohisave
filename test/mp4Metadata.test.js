import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMp4HeaderInfo } from '../src/utils/mp4Metadata.js';

function box(type, payload) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length, 0);
  header.write(type, 4, 4, 'ascii');
  return Buffer.concat([header, payload]);
}

export function buildSampleMp4Buffer({ width = 1080, height = 1920, durationSeconds = 12 } = {}) {
  const ftyp = box('ftyp', Buffer.from('isom\x00\x00\x02\x00isomiso2avc1mp41', 'latin1'));

  // mvhd v0: timescale=1000, duration=durationSeconds*1000
  const mvhdPayload = Buffer.alloc(100);
  mvhdPayload.writeUInt32BE(1000, 12);
  mvhdPayload.writeUInt32BE(durationSeconds * 1000, 16);
  const mvhd = box('mvhd', mvhdPayload);

  // tkhd v0: width & height at offset 76 and 80 (16.16 fixed point)
  const tkhdPayload = Buffer.alloc(84);
  tkhdPayload.writeUInt32BE(width * 65536, 76);
  tkhdPayload.writeUInt32BE(height * 65536, 80);
  const tkhd = box('tkhd', tkhdPayload);

  // hdlr: handler_type='vide' at offset 8
  const hdlrPayload = Buffer.alloc(24);
  hdlrPayload.write('vide', 8, 4, 'ascii');
  const hdlr = box('hdlr', hdlrPayload);

  // stsd: 1 entry with codec 'avc1'
  const stsdEntry = Buffer.alloc(16);
  stsdEntry.writeUInt32BE(16, 0);
  stsdEntry.write('avc1', 4, 4, 'ascii');
  const stsdHeader = Buffer.alloc(8);
  stsdHeader.writeUInt32BE(1, 4);
  const stsd = box('stsd', Buffer.concat([stsdHeader, stsdEntry]));

  const stbl = box('stbl', stsd);
  const minf = box('minf', stbl);
  const mdia = box('mdia', Buffer.concat([hdlr, minf]));
  const trak = box('trak', Buffer.concat([tkhd, mdia]));
  const moov = box('moov', Buffer.concat([mvhd, trak]));
  const mdat = box('mdat', Buffer.alloc(64, 0xaa));

  return Buffer.concat([ftyp, moov, mdat]);
}

test('extracts real dimensions, duration, and codec from MP4 boxes', () => {
  const buf = buildSampleMp4Buffer({ width: 1080, height: 1920, durationSeconds: 15 });
  const parsed = parseMp4HeaderInfo(buf);
  assert.ok(parsed);
  assert.equal(parsed.isMp4, true);
  assert.equal(parsed.width, 1080);
  assert.equal(parsed.height, 1920);
  assert.equal(parsed.durationSeconds, 15);
  assert.equal(parsed.videoCodec, 'avc1');
});

test('returns null cleanly for non-MP4 buffers', () => {
  assert.equal(parseMp4HeaderInfo(Buffer.from('not a video file')), null);
  assert.equal(parseMp4HeaderInfo(null), null);
});
