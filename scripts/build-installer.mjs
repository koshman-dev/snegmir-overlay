import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const releaseDir = path.join(rootDir, 'release');
fs.mkdirSync(releaseDir, { recursive: true });

if (process.platform !== 'win32') {
  console.error('[build:installer] SnegmirSetup.exe can only be compiled on Windows.');
  process.exit(1);
}

const cscCandidates = [
  path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
];
const cscPath = cscCandidates.find((p) => fs.existsSync(p));
if (!cscPath) {
  console.error('[build:installer] .NET Framework 4.x csc.exe not found.');
  process.exit(1);
}

const outExe = path.join(releaseDir, 'SnegmirSetup.exe');
const srcCs = path.join(rootDir, 'installer', 'SnegmirSetup.cs');
const manifest = path.join(rootDir, 'installer', 'app.manifest');
const iconPath = path.join(rootDir, 'build', 'icon.ico');

const args = [
  '/nologo',
  '/target:winexe',
  '/optimize+',
  `/out:${outExe}`,
  `/win32manifest:${manifest}`,
  ...(fs.existsSync(iconPath) ? [`/win32icon:${iconPath}`] : []),
  '/r:System.dll',
  '/r:System.Core.dll',
  '/r:System.Drawing.dll',
  '/r:System.Windows.Forms.dll',
  '/r:System.IO.Compression.dll',
  '/r:System.IO.Compression.FileSystem.dll',
  '/r:System.Web.Extensions.dll',
  srcCs,
];

console.log(`[build:installer] Compiling ${outExe} with ${cscPath}...`);
const res = spawnSync(cscPath, args, { stdio: 'inherit', shell: false });
if (res.status !== 0) {
  console.error('[build:installer] Compilation failed with exit code:', res.status);
  process.exit(res.status ?? 1);
}

const stats = fs.statSync(outExe);
const kb = (stats.size / 1024).toFixed(1);
const sha = crypto.createHash('sha256').update(fs.readFileSync(outExe)).digest('hex');
console.log(`[build:installer] Ready: ${outExe} (${kb} KB, SHA-256: ${sha})`);
