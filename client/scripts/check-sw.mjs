// Post-build SW safety check: fails if the precache includes any /api URL or
// the SW lacks the navigation denylist for /api and /i.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const swPath = path.join(dist, 'sw.js');
if (!fs.existsSync(swPath)) {
  console.error('FAIL: dist/sw.js not found — run `npm run build` first.');
  process.exit(1);
}
const sw = fs.readFileSync(swPath, 'utf8');
const failures = [];

// precache manifest must not contain /api URLs
const manifest = sw.match(/precacheAndRoute\(\s*\[([\s\S]*?)\]\s*[,)]/)?.[1] || '';
const precache = [...manifest.matchAll(/(?:\burl|["']url["'])\s*:\s*["']([^"']+)["']/g)].map(m => m[1]);
if (!precache.some(url => /(^|\/)index\.html$/.test(url))) failures.push('missing index.html or unreadable manifest');
if (!precache.some(url => /\.js$/.test(url))) failures.push('no JS entry in precache');
if (!precache.includes('community.webp')) failures.push('missing offline neighbourhood poster');
if (precache.some(url => /\/stage-.*\.js$/.test(url))) failures.push('optional 3D renderer is precached');
if (precache.some(url => /^\/?(?:api|i)(?:\/|$)/.test(new URL(url, 'https://local.test').pathname))) {
  failures.push('precache contains an API or share URL');
}
if (!sw.includes('\\/api\\/') && !sw.includes('/api/') ) failures.push('SW missing /api navigation denylist');
if (!sw.includes('\\/i\\/') && !sw.includes('/i/')) failures.push('SW missing /i navigation denylist');

if (failures.length) {
  console.error('FAIL:\n' + failures.join('\n'));
  process.exit(1);
}
console.log(`PASS: sw.js precaches ${precache.length} shell assets, no /api URLs, navigation denylist present.`);
