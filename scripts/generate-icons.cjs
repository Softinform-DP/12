/**
 * Generate PNG app icons from scratch using pure Node.js (no dependencies).
 *
 * Creates simple branded square icons with the GrainCheck green color (#2E7D32)
 * and a white "G" letter centered.
 *
 * Sizes: 192x192 and 512x512 (for PWA manifest)
 *
 * Usage: node scripts/generate-icons.js
 *
 * For production-quality icons with the wheat SVG, use:
 *   npm install sharp
 *   node -e "const sharp = require('sharp'); sharp('public/favicon.svg').resize(512).png().toFile('public/icons/icon-512.png')"
 *   node -e "const sharp = require('sharp'); sharp('public/favicon.svg').resize(192).png().toFile('public/icons/icon-192.png')"
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function createPNG(size) {
  // Brand color #2E7D32 → RGB(46, 125, 50)
  const r = 46, g = 125, b = 50;

  // Create raw pixel data (RGBA) with filter byte per row
  const rowSize = size * 4 + 1; // 4 bytes per pixel + 1 filter byte
  const rawData = Buffer.alloc(rowSize * size);

  for (let y = 0; y < size; y++) {
    rawData[y * rowSize] = 0; // None filter
    for (let x = 0; x < size; x++) {
      const offset = y * rowSize + 1 + x * 4;

      // Round corners (radius = size * 0.1875 ≈ 18.75%)
      const cornerRadius = Math.floor(size * 0.1875);
      let inCorner = false;

      // Check if pixel is outside rounded corners
      const cx = (x < cornerRadius) ? cornerRadius : (x >= size - cornerRadius) ? size - cornerRadius - 1 : x;
      const cy = (y < cornerRadius) ? cornerRadius : (y >= size - cornerRadius) ? size - cornerRadius - 1 : y;

      if (cx !== x || cy !== y) {
        const dx = x - cx;
        const dy = y - cy;
        inCorner = (dx * dx + dy * dy) > (cornerRadius * cornerRadius);
      }

      if (inCorner) {
        rawData[offset] = 0;
        rawData[offset + 1] = 0;
        rawData[offset + 2] = 0;
        rawData[offset + 3] = 0; // transparent
      } else {
        // Draw a white "G" letter in center area
        const isWhite = isGLetter(x, y, size);
        rawData[offset] = isWhite ? 255 : r;
        rawData[offset + 1] = isWhite ? 255 : g;
        rawData[offset + 2] = isWhite ? 255 : b;
        rawData[offset + 3] = 255;
      }
    }
  }

  // Compress pixel data
  const compressed = zlib.deflateSync(rawData, { level: 9 });

  // Build PNG file
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR chunk
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);  // width
  ihdr.writeUInt32BE(size, 4);  // height
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type (RGBA)
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const ihdrChunk = makeChunk('IHDR', ihdr);
  const idatChunk = makeChunk('IDAT', compressed);
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

function isGLetter(x, y, size) {
  // Draw a simple "G" letter in the center
  const cx = size / 2;
  const cy = size / 2;
  const outerR = size * 0.28;
  const innerR = size * 0.20;
  const strokeW = outerR - innerR;

  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.sqrt(dx * dx + dy * dy);

  // Ring of the G
  if (dist >= innerR && dist <= outerR) {
    const angle = Math.atan2(dy, dx);
    // G opening: right side, between -40° and +40°
    if (angle > -0.7 && angle < 0.7 && dx > 0) {
      // The horizontal bar of G (only bottom half of the opening)
      if (dy >= -strokeW / 2 && dy <= strokeW / 2 && x >= cx && x <= cx + outerR) {
        return true;
      }
      return false;
    }
    return true;
  }

  // Horizontal bar of G
  if (dy >= -strokeW / 2 && dy <= strokeW / 2 && x >= cx && x <= cx + outerR) {
    return true;
  }

  return false;
}

function makeChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);

  const typeBuffer = Buffer.from(type, 'ascii');

  const crcData = Buffer.concat([typeBuffer, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcData), 0);

  return Buffer.concat([length, typeBuffer, data, crc]);
}

function crc32(data) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
    }
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

// Generate icons
const iconsDir = path.join(__dirname, '..', 'public', 'icons');
if (!fs.existsSync(iconsDir)) {
  fs.mkdirSync(iconsDir, { recursive: true });
}

for (const size of [192, 512]) {
  const png = createPNG(size);
  const filepath = path.join(iconsDir, `icon-${size}.png`);
  fs.writeFileSync(filepath, png);
  console.log(`Created ${filepath} (${png.length} bytes)`);
}

console.log('\nDone! For production-quality icons with wheat SVG, install sharp and run:');
console.log('  npx sharp -i public/favicon.svg -o public/icons/icon-192.png resize 192');
console.log('  npx sharp -i public/favicon.svg -o public/icons/icon-512.png resize 512');
