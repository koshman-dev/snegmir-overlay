import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const releaseDir = path.join(rootDir, 'release');
const unpackedDir = path.join(releaseDir, 'win-unpacked');

const isWin = process.platform === 'win32';
const builderArgs = ['electron-builder', '--win', 'dir'];

console.log('[package:zip] Running electron-builder --win dir...');
const buildRes = isWin
  ? spawnSync('cmd.exe', ['/d', '/s', '/c', ['npx.cmd', ...builderArgs].join(' ')], {
      cwd: rootDir,
      stdio: 'inherit',
      shell: false,
      env: {
        ...process.env,
        CSC_IDENTITY_AUTO_DISCOVERY: 'false',
      },
    })
  : spawnSync('npx', builderArgs, {
      cwd: rootDir,
      stdio: 'inherit',
      shell: false,
      env: {
        ...process.env,
        CSC_IDENTITY_AUTO_DISCOVERY: 'false',
      },
    });

if (buildRes.status !== 0) {
  console.error('[package:zip] electron-builder failed with exit code:', buildRes.status);
  process.exit(buildRes.status ?? 1);
}

if (!fs.existsSync(unpackedDir)) {
  console.error(`[package:zip] Unpacked directory not found: ${unpackedDir}`);
  process.exit(1);
}

// Trim unused Chromium locale .pak files to reduce archive size (~35 MB saved)
const localesDir = path.join(unpackedDir, 'locales');
const KEEP_LOCALES = new Set(['ru.pak', 'en-US.pak']);
if (fs.existsSync(localesDir)) {
  for (const entry of fs.readdirSync(localesDir)) {
    if (entry.endsWith('.pak') && !KEEP_LOCALES.has(entry)) {
      try {
        fs.unlinkSync(path.join(localesDir, entry));
      } catch {
        // ignore
      }
    }
  }
}

const zipFileName = `SnegmirOverlay-${pkg.version}-win-x64.zip`;
const zipFilePath = path.join(releaseDir, zipFileName);

if (fs.existsSync(zipFilePath)) {
  fs.unlinkSync(zipFilePath);
}

console.log(`[package:zip] Creating portable archive ${zipFileName}...`);
const zip = new AdmZip();
zip.addLocalFolder(unpackedDir, 'SnegmirOverlay');
const readmeSrc = path.join(rootDir, 'build', 'Инструкция.txt');
if (fs.existsSync(readmeSrc)) {
  zip.addLocalFile(readmeSrc, 'SnegmirOverlay', 'Инструкция.txt');
}
zip.writeZip(zipFilePath);

const stats = fs.statSync(zipFilePath);
const sizeMb = (stats.size / (1024 * 1024)).toFixed(2);
console.log(`[package:zip] Ready: ${zipFilePath} (${sizeMb} MB)`);
