import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../src/assets');
fs.mkdirSync(outDir, { recursive: true });

// Minimal pure-Node PNG encoder for crisp rounded indigo AssetFlow "AF" shield icon
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function renderIconPng(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const rCorner = size * 0.22;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      // Rounded square mask
      const dx = Math.max(0, Math.abs(x - (size - 1) / 2) - ((size - 1) / 2 - rCorner));
      const dy = Math.max(0, Math.abs(y - (size - 1) / 2) - ((size - 1) / 2 - rCorner));
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > rCorner + 0.5) {
        raw[px] = 0; raw[px + 1] = 0; raw[px + 2] = 0; raw[px + 3] = 0;
        continue;
      }

      // Subtle indigo gradient (#4f46e5 -> #6366f1)
      const t = (x + y) / (2 * size);
      let r = Math.round(79 + t * 24);
      let g = Math.round(70 + t * 32);
      let b = Math.round(229 + t * 12);

      // Draw crisp white geometric shield/diamond + inner checkmark mark
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;

      const inOuterShield =
        ny >= 0.19 &&
        ny <= 0.82 &&
        Math.abs(nx - 0.5) <= (ny < 0.52 ? 0.30 : Math.max(0, 0.30 * (1 - (ny - 0.52) / 0.31)));

      const inInnerShield =
        ny >= 0.26 &&
        ny <= 0.74 &&
        Math.abs(nx - 0.5) <= (ny < 0.50 ? 0.22 : Math.max(0, 0.22 * (1 - (ny - 0.50) / 0.25)));

      // Crisp inner check stroke
      const checkLeft = ny >= 0.48 && ny <= 0.60 && Math.abs(ny - (nx * 0.95 + 0.16)) < 0.055 && nx >= 0.36 && nx <= 0.49;
      const checkRight = ny >= 0.39 && ny <= 0.60 && Math.abs(ny - (-nx * 1.15 + 1.16)) < 0.055 && nx >= 0.46 && nx <= 0.67;

      if ((inOuterShield && !inInnerShield) || checkLeft || checkRight) {
        r = 255; g = 255; b = 255;
      }

      const alpha = dist > rCorner - 0.5 ? Math.round(255 * Math.max(0, rCorner + 0.5 - dist)) : 255;
      raw[px] = r; raw[px + 1] = g; raw[px + 2] = b; raw[px + 3] = alpha;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [16, 32, 48, 128]) {
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), renderIconPng(size));
}
console.log('Generated AssetFlow Companion icons (16, 32, 48, 128 px).');
