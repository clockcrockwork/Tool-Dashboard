// The production build for the e2e (e2e/production.spec.ts, e2e/pwa.spec.ts; P3c). Serves `dist/` like a static host.
// For the new-version tests, a browser context with the cookie `lgd-sw=<tag>` gets `sw.js` with `// <tag>` appended: one
// byte changed, as a new deployment would be. The cookie keeps each test's "deployment" to its own context.
// Usage: node e2e/support/prod-server.mjs <port>
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../dist');
const port = Number(process.argv[2] ?? 4191);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
  '.woff2': 'font/woff2', '.woff': 'font/woff',
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(root, path));
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    let body = await readFile(file);
    if (path === '/sw.js') {
      const tag = /(?:^|;\s*)lgd-sw=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
      if (tag) body = Buffer.concat([body, Buffer.from('\n// ' + tag + '\n')]);
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, '127.0.0.1');
