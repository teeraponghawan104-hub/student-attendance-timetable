const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const OUT_DIR = path.resolve(__dirname, '../assets/icons');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function inRoundedRect(x, y, rx, ry, rw, rh, r) {
  if (x < rx || x > rx + rw || y < ry || y > ry + rh) return false;
  const cx = Math.max(rx + r, Math.min(x, rx + rw - r));
  const cy = Math.max(ry + r, Math.min(y, ry + rh - r));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const wx = px - x1;
  const wy = py - y1;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - x1, py - y1);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - x2, py - y2);
  const b = c1 / c2;
  return Math.hypot(px - (x1 + b * vx), py - (y1 + b * vy));
}

const COLORS = {
  transparent: [0, 0, 0, 0],
  slate: [30, 41, 59, 255],
  slateMid: [51, 65, 85, 255],
  white: [255, 255, 255, 255],
  pin: [203, 213, 225, 255],
  cellGreen: [134, 239, 172, 255],
  cellRed: [252, 165, 165, 255],
  cellGray: [226, 232, 240, 255],
  emerald: [22, 163, 74, 255]
};

function sampleLogo(u, v, options) {
  // Map [0..1] canvas to 128x128 design space
  let gx = u * 128;
  let gy = v * 128;

  if (options.fullBleed) {
    // Base full bleed slate background
    if (options.scaleInner) {
      gx = (u - 0.5) / options.scaleInner * 128 + 64;
      gy = (v - 0.5) / options.scaleInner * 128 + 64;
    }
  } else {
    if (!inRoundedRect(gx, gy, 4, 4, 120, 120, 28)) {
      return COLORS.transparent;
    }
  }

  let color = COLORS.slate;

  // Emerald badge outer ring (acts as border cutout)
  const dBadge = Math.hypot(gx - 90, gy - 90);
  if (dBadge <= 26.5) {
    if (dBadge <= 21.5) {
      // Checkmark path: (80, 90.5) -> (86.5, 97) -> (100, 83.5)
      const d1 = distToSegment(gx, gy, 80, 90.5, 86.5, 97);
      const d2 = distToSegment(gx, gy, 86.5, 97, 100, 83.5);
      if (Math.min(d1, d2) <= 2.75) {
        return COLORS.white;
      }
      return COLORS.emerald;
    }
    return COLORS.slate;
  }

  // Timetable Register Card
  if (inRoundedRect(gx, gy, 24, 24, 68, 72, 10)) {
    color = COLORS.white;
    if (gy <= 42) {
      color = COLORS.slateMid;
    } else if (inRoundedRect(gx, gy, 32, 50, 14, 11, 3)) {
      color = COLORS.cellGreen;
    } else if (inRoundedRect(gx, gy, 51, 50, 14, 11, 3)) {
      color = COLORS.cellGreen;
    } else if (inRoundedRect(gx, gy, 70, 50, 14, 11, 3)) {
      color = COLORS.cellGray;
    } else if (inRoundedRect(gx, gy, 32, 66, 14, 11, 3)) {
      color = COLORS.cellGreen;
    } else if (inRoundedRect(gx, gy, 51, 66, 14, 11, 3)) {
      color = COLORS.cellRed;
    } else if (inRoundedRect(gx, gy, 70, 66, 14, 11, 3)) {
      color = COLORS.cellGray;
    } else if (inRoundedRect(gx, gy, 32, 82, 33, 6, 3)) {
      color = COLORS.pin;
    }
  }

  // Calendar pins
  if (inRoundedRect(gx, gy, 38, 18, 6, 12, 3) || inRoundedRect(gx, gy, 72, 18, 6, 12, 3)) {
    color = COLORS.pin;
  }

  return color;
}

function renderIcon(size, options) {
  const ss = 4;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const c = sampleLogo(u, v, options);
          r += c[0];
          g += c[1];
          b += c[2];
          a += c[3];
        }
      }
      const n = ss * ss;
      const idx = (y * size + x) * 4;
      buf[idx] = Math.round(r / n);
      buf[idx + 1] = Math.round(g / n);
      buf[idx + 2] = Math.round(b / n);
      buf[idx + 3] = Math.round(a / n);
    }
  }
  return encodePNG(size, size, buf);
}

fs.mkdirSync(OUT_DIR, { recursive: true });

const targets = [
  { file: 'favicon-32.png', size: 32, options: { fullBleed: false } },
  { file: 'apple-touch-icon.png', size: 180, options: { fullBleed: true, scaleInner: 0.92 } },
  { file: 'icon-192.png', size: 192, options: { fullBleed: false } },
  { file: 'icon-512.png', size: 512, options: { fullBleed: false } },
  { file: 'icon-maskable-512.png', size: 512, options: { fullBleed: true, scaleInner: 0.78 } }
];

for (const t of targets) {
  const png = renderIcon(t.size, t.options);
  fs.writeFileSync(path.join(OUT_DIR, t.file), png);
  console.log(`Generated ${t.file} (${t.size}x${t.size}, ${png.length} bytes)`);
}
