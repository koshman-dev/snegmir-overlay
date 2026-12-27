import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const releaseDir = path.join(rootDir, 'release');

const targets = [
  'SnegmirSetup.exe',
  `SnegmirOverlay-${pkg.version}-win-x64.zip`,
];

const lines = [];
for (const name of targets) {
  const fullPath = path.join(releaseDir, name);
  if (!fs.existsSync(fullPath)) continue;
  const hash = crypto.createHash('sha256').update(fs.readFileSync(fullPath)).digest('hex');
  lines.push(`${hash}  ${name}`);
}

if (lines.length === 0) {
  console.error('[checksums] No release artifacts found in release/.');
  process.exit(1);
}

const outPath = path.join(releaseDir, 'SHA256SUMS.txt');
fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
console.log(`[checksums] Written ${outPath}:\n${lines.join('\n')}`);
