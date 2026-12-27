import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';

function spawnNpx(args, env = {}) {
  if (isWin) {
    const commandLine = ['npx.cmd', ...args].join(' ');
    return spawn('cmd.exe', ['/d', '/s', '/c', commandLine], {
      cwd: rootDir,
      stdio: 'inherit',
      shell: false,
      env: { ...process.env, ...env },
    });
  }
  return spawn('npx', args, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: false,
    env: { ...process.env, ...env },
  });
}

async function waitForPort(url, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Vite dev server did not start at ${url}`);
}

async function main() {
  const tsc = spawnNpx(['tsc', '-p', 'tsconfig.electron.json']);
  await new Promise((resolve, reject) => {
    tsc.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`tsc exited with ${code}`))));
  });

  const vite = spawnNpx(['vite', '--port', '5179', '--strictPort']);
  const tscWatch = spawnNpx(['tsc', '-p', 'tsconfig.electron.json', '--watch', '--preserveWatchOutput']);

  await waitForPort('http://127.0.0.1:5179');

  const electron = spawnNpx(['electron', '.'], {
    VITE_DEV_SERVER_URL: 'http://127.0.0.1:5179',
  });

  const shutdown = () => {
    vite.kill();
    tscWatch.kill();
    electron.kill();
    process.exit(0);
  };

  electron.on('exit', shutdown);
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
