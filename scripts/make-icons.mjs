// Draws the app icons. Run: node scripts/make-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const out = path.resolve('apps/mobile/assets');
fs.mkdirSync(out, { recursive: true });

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 3x3 supersampling for smooth edges
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
        const p = pixel((x + (sx + 0.5) / 3) / size, (y + (sy + 0.5) / 3) / size);
        r += p[0] * p[3]; g += p[1] * p[3]; b += p[2] * p[3]; a += p[3];
      }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = a ? r / a : 0; raw[o + 1] = a ? g / a : 0; raw[o + 2] = a ? b / a : 0; raw[o + 3] = (a / 9) * 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const rrect = (x, y, x0, y0, x1, y1, r) => {
  const cx = Math.min(Math.max(x, x0 + r), x1 - r), cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return x >= x0 && x <= x1 && y >= y0 && y <= y1 && Math.hypot(x - cx, y - cy) <= r;
};
const circle = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) <= r;

/** A car seen from the front, in the unit square scaled by s around the centre. */
function car(x, y, s) {
  const u = (x - 0.5) / s + 0.5, v = (y - 0.5) / s + 0.5;
  const cabin = v >= 0.30 && v <= 0.50 && Math.abs(u - 0.5) <= 0.17 + (v - 0.30) * 0.45;
  const glass = v >= 0.335 && v <= 0.47 && Math.abs(u - 0.5) <= 0.135 + (v - 0.335) * 0.42;
  const body = rrect(u, v, 0.20, 0.47, 0.80, 0.66, 0.06);
  const wheels = rrect(u, v, 0.24, 0.62, 0.36, 0.74, 0.03) || rrect(u, v, 0.64, 0.62, 0.76, 0.74, 0.03);
  const lights = circle(u, v, 0.29, 0.555, 0.04) || circle(u, v, 0.71, 0.555, 0.04);
  const grille = rrect(u, v, 0.40, 0.535, 0.60, 0.585, 0.02);
  if (lights || grille || glass) return 'hole';
  return cabin || body || wheels ? 'fill' : null;
}

const NAVY = [18, 35, 63], WHITE = [255, 255, 255], BLUE = [96, 165, 250];
const write = (name, size, pixel) => fs.writeFileSync(path.join(out, name), png(size, pixel));

const full = (s, rounded) => (x, y) => {
  if (rounded && !rrect(x, y, 0, 0, 1, 1, 0.22)) return [0, 0, 0, 0];
  const c = car(x, y, s);
  return c === 'fill' ? [...WHITE, 1] : c === 'hole' && circle(x, y, 0.5, 0.5, 1) && car(x, y, s) ? [...(Math.abs(y - 0.555) < 0.05 * s + 0.02 && Math.abs(x - 0.5) > 0.15 * s ? BLUE : NAVY), 1] : [...NAVY, 1];
};
const mono = (s) => (x, y) => (car(x, y, s) === 'fill' ? [...WHITE, 1] : [0, 0, 0, 0]);
const fore = (s) => (x, y) => {
  const c = car(x, y, s);
  return c === 'fill' ? [...WHITE, 1] : [0, 0, 0, 0];
};

write('icon.png', 1024, full(1.15, false));
write('favicon.png', 64, full(1.15, true));
write('splash-icon.png', 512, mono(1.15));
// Adaptive icons keep the drawing inside the middle two thirds.
write('android-icon-foreground.png', 512, fore(0.72));
write('android-icon-monochrome.png', 512, mono(0.72));
console.log('icons written to', out);
