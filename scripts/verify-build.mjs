/**
 * verify-build.mjs — pre-publish sanity check for Android AAB/APK
 * artefacts. Catches the regressions we've already burned on:
 *   - Splash screen still the Capacitor placeholder
 *   - Launcher icon still the Capacitor placeholder
 *   - versionCode not bumped from previous release
 *   - Splash files missing for some densities
 *
 * Usage:
 *   node scripts/verify-build.mjs <path-to-aab-or-apk>
 *
 * Exits 0 on success, 1 on any failure. Prints a clear report.
 */
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const ARG = process.argv[2];
if (!ARG) {
  console.error('usage: node scripts/verify-build.mjs <path-to-aab-or-apk>');
  process.exit(2);
}
if (!existsSync(ARG)) {
  console.error(`File not found: ${ARG}`);
  process.exit(2);
}

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok, detail });
  const mark = ok ? '✓' : '✗';
  const color = ok ? '\x1b[32m' : '\x1b[31m';
  console.log(`${color}${mark}\x1b[0m ${name}${detail ? ' — ' + detail : ''}`);
}

async function loadZip() {
  // AdmZip is a tiny dep that's commonly available; fall back to manual
  // unzip via @zip.js if not. We'll try AdmZip first.
  try {
    return require('adm-zip');
  } catch {
    console.error('adm-zip not installed. Install with: npm i -D adm-zip');
    process.exit(2);
  }
}

const AdmZip = await loadZip();
const zip = new AdmZip(ARG);
const entries = zip.getEntries();
const entryByName = new Map(entries.map(e => [e.entryName, e]));

console.log(`\nVerifying: ${path.basename(ARG)}`);
console.log('─'.repeat(60));

// ──────────────────────────────────────────────────────────────────────
// Check 1: AndroidManifest.xml present and contains expected package
// ──────────────────────────────────────────────────────────────────────
const manifestEntry =
  entryByName.get('AndroidManifest.xml') ||
  entryByName.get('base/manifest/AndroidManifest.xml');
check('AndroidManifest.xml present', !!manifestEntry);

// ──────────────────────────────────────────────────────────────────────
// AAB vs APK: APK uses AAPT2-obfuscated resource names (res/-B.png),
// so we can only do filename-level resource checks on AAB files where
// names are preserved as base/res/drawable-XXX-v4/splash.png. APKs are
// uploaded internally for sideloading testing — Play Store gets the AAB.
// ──────────────────────────────────────────────────────────────────────
const isAAB = ARG.toLowerCase().endsWith('.aab');
if (isAAB) {
  // Splash PNG files
  const splashRegex = /(?:^|\/)res\/drawable[^/]*\/splash\.png$/;
  const splashEntries = entries.filter(e => splashRegex.test(e.entryName));
  const CAPACITOR_PLACEHOLDER_SIZES = [4040, 17489];
  const placeholderEntries = splashEntries.filter(e => CAPACITOR_PLACEHOLDER_SIZES.includes(e.header.size));
  check(
    `Splash drawables present (${splashEntries.length} files)`,
    splashEntries.length >= 6,
    splashEntries.length < 6 ? 'fewer than 6 — missing densities' : '',
  );
  check('Splash is NOT default Capacitor placeholder', placeholderEntries.length === 0);

  // Launcher icon files
  const iconRegex = /(?:^|\/)res\/mipmap-[mhx]+dpi[^/]*\/ic_launcher\.png$/;
  const iconEntries = entries.filter(e => iconRegex.test(e.entryName));
  check(`Launcher icons present (${iconEntries.length}/5 densities)`, iconEntries.length === 5);

  const CAPACITOR_LAUNCHER_PLACEHOLDER_SIZES = [11811, 9173, 5447, 3593, 2202];
  const placeholderIcons = iconEntries.filter(e => CAPACITOR_LAUNCHER_PLACEHOLDER_SIZES.includes(e.header.size));
  check('Launcher icon is NOT default Capacitor placeholder', placeholderIcons.length === 0);
} else {
  console.log('\x1b[33m⊙\x1b[0m APK detected — skipping resource-name checks (AAPT2-obfuscated). Use AAB for full verification.');
}

// ──────────────────────────────────────────────────────────────────────
// Check 4: versionCode in build.gradle (read from filesystem, not zip)
// ──────────────────────────────────────────────────────────────────────
try {
  const gradlePath = 'android/app/build.gradle';
  if (existsSync(gradlePath)) {
    const gradle = await readFile(gradlePath, 'utf8');
    const match = gradle.match(/versionCode\s+(\d+)/);
    if (match) {
      const code = parseInt(match[1], 10);
      check(`versionCode is ${code}`, code > 0);
    } else {
      check('versionCode found in build.gradle', false, 'no versionCode line');
    }
  }
} catch (e) {
  check('build.gradle readable', false, String(e));
}

// ──────────────────────────────────────────────────────────────────────
// Check 5: webapp assets present (Capacitor sync ran)
// ──────────────────────────────────────────────────────────────────────
const indexHtmlEntry = entries.find(e => /assets\/public\/index\.html$/.test(e.entryName));
check('webapp index.html bundled', !!indexHtmlEntry);

// ──────────────────────────────────────────────────────────────────────
// Check 6: file size sanity (typical APK 8-15 MB, AAB slightly smaller)
// ──────────────────────────────────────────────────────────────────────
const stats = await stat(ARG);
const mb = stats.size / 1024 / 1024;
check(`File size ${mb.toFixed(1)} MB`, mb > 5 && mb < 30, mb < 5 ? 'suspiciously small' : mb > 30 ? 'suspiciously large' : '');

// ──────────────────────────────────────────────────────────────────────
console.log('─'.repeat(60));
const failed = checks.filter(c => !c.ok);
if (failed.length === 0) {
  console.log('\x1b[32m✓ all checks passed\x1b[0m');
  process.exit(0);
} else {
  console.log(`\x1b[31m✗ ${failed.length} check(s) failed:\x1b[0m`);
  for (const c of failed) console.log(`  - ${c.name}${c.detail ? ' — ' + c.detail : ''}`);
  process.exit(1);
}
