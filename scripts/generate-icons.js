import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.resolve(__dirname, '..', 'public', 'assets', 'icons');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const crcVal = crc32(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crcVal, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function mixColors(c1, c2, t) {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

function gradientColor(t) {
  const purple = [139, 92, 246];
  const pink = [236, 72, 153];
  const blue = [59, 130, 246];
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped < 0.52) {
    return mixColors(purple, pink, clamped / 0.52);
  }
  return mixColors(pink, blue, (clamped - 0.52) / 0.48);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  const dx = px - (ax + t * vx);
  const dy = py - (ay + t * vy);
  return Math.hypot(dx, dy);
}

function roundedBoxSdf(px, py, cx, cy, halfW, halfH, radius) {
  const qx = Math.abs(px - cx) - halfW + radius;
  const qy = Math.abs(py - cy) - halfH + radius;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

function sampleIconPixel(nx, ny, maskable = false) {
  // Normalized coordinates [0, 1] x [0, 1]
  let bgAlpha = 1;
  if (!maskable) {
    const sdf = roundedBoxSdf(nx, ny, 0.5, 0.5, 0.45, 0.45, 0.13);
    if (sdf > 0.012) return [0, 0, 0, 0];
    bgAlpha = Math.max(0, Math.min(1, (0.012 - sdf) / 0.012));
  }

  const gradT = nx * 0.55 + ny * 0.45;
  let [r, g, b] = gradientColor(gradT);

  // Subtle top-left glass sheen
  const sheen = Math.max(0, 1 - Math.hypot(nx - 0.25, ny - 0.2) * 1.65) * 0.22;
  r = lerp(r, 255, sheen);
  g = lerp(g, 255, sheen);
  b = lerp(b, 255, sheen);

  // Scale emblem slightly smaller on maskable icons to respect safe zone
  const s = maskable ? 0.78 : 1.0;
  const ex = (nx - 0.5) / s + 0.5;
  const ey = (ny - 0.5) / s + 0.5;

  // Stylized M + Download arrow + Tray
  const segments = [
    // M left stem, M left diag, M right diag, M right stem
    [0.24, 0.69, 0.24, 0.31, 0.043],
    [0.24, 0.31, 0.50, 0.56, 0.043],
    [0.50, 0.56, 0.76, 0.31, 0.043],
    [0.76, 0.31, 0.76, 0.69, 0.043],
    // Central download shaft & arrow
    [0.50, 0.34, 0.50, 0.64, 0.036],
    [0.50, 0.64, 0.405, 0.545, 0.035],
    [0.50, 0.64, 0.595, 0.545, 0.035],
    // Bottom dock bar
    [0.32, 0.765, 0.68, 0.765, 0.032],
  ];

  let minD = 999;
  for (const [ax, ay, bx, by, radius] of segments) {
    const d = distToSegment(ex, ey, ax, ay, bx, by) - radius;
    if (d < minD) minD = d;
  }

  const edgeSoftness = 0.008;
  const fgAlpha = Math.max(0, Math.min(1, (edgeSoftness - minD) / (edgeSoftness * 2)));

  r = lerp(r, 255, fgAlpha);
  g = lerp(g, 255, fgAlpha);
  b = lerp(b, 255, fgAlpha);

  return [Math.round(r), Math.round(g), Math.round(b), Math.round(bgAlpha * 255)];
}

function renderIcon(size, maskable = false) {
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      // 2x2 supersampling for crisp anti-aliased edges
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let sy = 0; sy < 2; sy += 1) {
        for (let sx = 0; sx < 2; sx += 1) {
          const nx = (x + (sx + 0.5) * 0.5) / size;
          const ny = (y + (sy + 0.5) * 0.5) / size;
          const [r, g, b, a] = sampleIconPixel(nx, ny, maskable);
          sr += r;
          sg += g;
          sb += b;
          sa += a;
        }
      }
      const idx = (y * size + x) * 4;
      buf[idx] = Math.round(sr / 4);
      buf[idx + 1] = Math.round(sg / 4);
      buf[idx + 2] = Math.round(sb / 4);
      buf[idx + 3] = Math.round(sa / 4);
    }
  }
  return encodePng(size, size, buf);
}

function renderSplash(width = 750, height = 1334) {
  const buf = Buffer.alloc(width * height * 4);
  const logoSize = 210;
  const logoLeft = (width - logoSize) / 2;
  const logoTop = (height - logoSize) / 2 - 40;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const nx = x / width;
      const ny = y / height;

      // Deep dark rich ambient gradient with subtle purple/pink/blue glow
      const glow1 = Math.max(0, 1 - Math.hypot(nx - 0.25, ny - 0.28) * 1.7);
      const glow2 = Math.max(0, 1 - Math.hypot(nx - 0.78, ny - 0.68) * 1.7);

      let r = 11 + glow1 * 72 + glow2 * 25;
      let g = 13 + glow1 * 28 + glow2 * 52;
      let b = 26 + glow1 * 120 + glow2 * 135;

      if (x >= logoLeft && x < logoLeft + logoSize && y >= logoTop && y < logoTop + logoSize) {
        const lnx = (x - logoLeft) / logoSize;
        const lny = (y - logoTop) / logoSize;
        const [lr, lg, lb, la] = sampleIconPixel(lnx, lny, false);
        const alpha = la / 255;
        r = lerp(r, lr, alpha);
        g = lerp(g, lg, alpha);
        b = lerp(b, lb, alpha);
      }

      const idx = (y * width + x) * 4;
      buf[idx] = Math.max(0, Math.min(255, Math.round(r)));
      buf[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      buf[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      buf[idx + 3] = 255;
    }
  }

  return encodePng(width, height, buf);
}

async function main() {
  await fs.mkdir(outDir, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(outDir, 'favicon-32.png'), renderIcon(32, false)),
    fs.writeFile(path.join(outDir, 'apple-touch-icon.png'), renderIcon(180, true)),
    fs.writeFile(path.join(outDir, 'icon-192.png'), renderIcon(192, false)),
    fs.writeFile(path.join(outDir, 'icon-512.png'), renderIcon(512, false)),
    fs.writeFile(path.join(outDir, 'icon-maskable-512.png'), renderIcon(512, true)),
    fs.writeFile(path.join(outDir, 'splash-screen.png'), renderSplash(750, 1334)),
  ]);
  console.log('[MohiSave] Generated PWA icons and splash screen in public/assets/icons/');
}

main().catch((err) => {
  console.error('[MohiSave] Icon generation failed:', err);
  process.exit(1);
});
