// The production build for the e2e (e2e/production.spec.ts, e2e/pwa.spec.ts; P3c). Serves `dist/` like a static host.
// For the new-version tests, `GET /__lgd-deploy?tag=<tag>` makes a new deployment on that port: its `sw.js` then has the
// version (the cache name) `<version>-<tag>`, so the old caches are dropped as in a real update. `tag=` goes back to the
// build as it is. Each port keeps its own deployment, and e2e/pwa.spec.ts gives each Playwright project its own port (its
// tests run one after another there). A cookie or the User-Agent cannot tell the browsers apart: WebKit's update check of
// `sw.js` does not always send the cookie, and Chromium's worker does not use the emulated User-Agent.
// One deployment per port means two tests of one project must not run at the same time (they would redeploy under each
// other): fine with `fullyParallel: false` (one file runs on one worker, in order); for `--repeat-each`, add `--workers 1`.
// Usage: node e2e/support/prod-server.mjs <port> [<port>…]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, isAbsolute, join, normalize, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../dist');
const ports = process.argv.slice(2).map(Number);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm',
};

function serve(port) {
  let deployed = '';
  createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/__lgd-deploy') {
      const tag = url.searchParams.get('tag') ?? '';
      if (/^[\w-]*$/.test(tag)) deployed = tag;
      res.writeHead(204).end();
      return;
    }
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(root, path));
    const rel = relative(root, file);
    if (rel.startsWith('..') || isAbsolute(rel)) { res.writeHead(403).end(); return; }
    let body = await readFile(file);
    if (path === '/sw.js') {
      const tag = deployed;
      if (tag) body = Buffer.from(body.toString('utf8').replace(/"version":"(\w+)"/, (_, v) => '"version":"' + v + '-' + tag + '"'));
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
  }).listen(port, '127.0.0.1');
}

for (const p of ports.length ? ports : [4191]) serve(p);
