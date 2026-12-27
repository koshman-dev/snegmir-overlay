import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

const PROD_CSP_META = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: http://127.0.0.1:8351 http://127.0.0.1:8350; connect-src 'self' https://requiembase.ru https://anomalybase.ru http://127.0.0.1:8351 http://127.0.0.1:8350;" />`;

const DEV_CSP_META = `<meta http-equiv="Content-Security-Policy" content="default-src 'self' http://127.0.0.1:5179; script-src 'self' 'unsafe-inline' http://127.0.0.1:5179; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: http://127.0.0.1:8351 http://127.0.0.1:8350; connect-src 'self' ws://127.0.0.1:5179 http://127.0.0.1:5179 https://requiembase.ru https://anomalybase.ru http://127.0.0.1:8351 http://127.0.0.1:8350;" />`;

function htmlCspPlugin(): Plugin {
  let isBuild = false;
  return {
    name: 'kosh-html-csp',
    configResolved(cfg) {
      isBuild = cfg.command === 'build';
    },
    transformIndexHtml(html) {
      return html.replace('<!-- CSP_PLACEHOLDER -->', isBuild ? PROD_CSP_META : DEV_CSP_META);
    },
  };
}

export default defineConfig({
  plugins: [react(), htmlCspPlugin()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'src/shared'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5179,
    strictPort: true,
  },
});
