import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths let the built game run from any folder or sub-path.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1400 },
  server: { port: 5173, strictPort: true, proxy: { '/api': { target: 'http://127.0.0.1:8787', configure: (proxy) => proxy.on('error', (_e, _req, res) => { if ('writeHead' in res) res.writeHead(200, { 'content-type': 'application/json' }).end('{"model":null}'); }) } } },
});
