/**
 * Generate all app icon sizes from the SVG source.
 *
 * Usage:
 *   npm install sharp --save-dev   (one-time)
 *   node scripts/generate-icons.mjs
 *
 * Outputs PNG files into public/icons/
 */
import sharp from 'sharp';
import { readFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const SVG_PATH = join(ROOT, 'public/icons/icon.svg');
const OUT_DIR = join(ROOT, 'public/icons');

mkdirSync(OUT_DIR, { recursive: true });

const svgBuffer = readFileSync(SVG_PATH);

// All sizes needed for Android, iOS, PWA, and stores
const sizes = [
  // PWA / web
  { name: 'icon-16.png', size: 16 },
  { name: 'icon-32.png', size: 32 },
  { name: 'icon-72.png', size: 72 },
  { name: 'icon-96.png', size: 96 },
  { name: 'icon-128.png', size: 128 },
  { name: 'icon-144.png', size: 144 },
  { name: 'icon-152.png', size: 152 },
  { name: 'icon-192.png', size: 192 },
  { name: 'icon-384.png', size: 384 },
  { name: 'icon-512.png', size: 512 },
  { name: 'apple-touch-icon.png', size: 180 },
  { name: 'favicon.png', size: 32 },

  // Android adaptive icon (foreground layer — 432dp at xxxhdpi = 432)
  { name: 'android-foreground-108.png', size: 108 },
  { name: 'android-foreground-162.png', size: 162 },
  { name: 'android-foreground-216.png', size: 216 },
  { name: 'android-foreground-324.png', size: 324 },
  { name: 'android-foreground-432.png', size: 432 },

  // iOS
  { name: 'ios-40.png', size: 40 },
  { name: 'ios-60.png', size: 60 },
  { name: 'ios-76.png', size: 76 },
  { name: 'ios-80.png', size: 80 },
  { name: 'ios-120.png', size: 120 },
  { name: 'ios-152.png', size: 152 },
  { name: 'ios-167.png', size: 167 },
  { name: 'ios-180.png', size: 180 },
  { name: 'ios-1024.png', size: 1024 },

  // Google Play store listing
  { name: 'playstore-512.png', size: 512 },
];

console.log(`Generating ${sizes.length} icons from ${SVG_PATH}...\n`);

for (const { name, size } of sizes) {
  const outPath = join(OUT_DIR, name);
  await sharp(svgBuffer)
    .resize(size, size)
    .png()
    .toFile(outPath);
  console.log(`  ${name} (${size}x${size})`);
}

console.log(`\nDone! ${sizes.length} icons generated in public/icons/`);
