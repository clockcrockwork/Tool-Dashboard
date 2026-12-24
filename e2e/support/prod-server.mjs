// The production build for the e2e (e2e/production.spec.ts, e2e/pwa.spec.ts; P3c). Serves `dist/` the way Cloudflare Pages
// does (P5c, docs/lgd/deploy.md): `/index.html` and `/name.html` answer 308 to the address without the file name, an
// unknown path gets `404.html` with 404, `_headers` is applied and not served. A plain static server hid that a page kept
// by the Service Worker from a redirected answer cannot be opened again.
// For the new-version tests, `GET /__lgd-deploy?tag=<tag>` makes a new deployment on that port: its `sw.js` then has the
// version (the cache name) `<version>-<tag>`, so the old caches are dropped as in a real update. `tag=` goes back to the
// build as it is. Each port keeps its own deployment, and e2e/pwa.spec.ts gives each Playwright project its own port (its
// tests run one after another there). A cookie or the User-Agent cannot tell the browsers apart: WebKit's update check of
// `sw.js` does not always send the cookie, and Chromium's worker does not use the emulated User-Agent.
// One deployment per port means two tests of one project must not run at the same time (they would redeploy under each
// other): fine with `fullyParallel: false` (one file runs on one worker, in order); for `--repeat-each`, add `--workers 1`.
// Usage: node e2e/support/prod-server.mjs <port> [<port>…]
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, normalize, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../dist');
const ports = process.argv.slice(2).map(Number);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm',
};

/** The headers of the `/*` rule in `_headers` (the only rule this app has; another one stops the server, so it is not missed). */
function pagesHeaders() {
  const out = {};
  for (const line of readFileSync(join(root, '_headers'), 'utf8').split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      if (line.trim() !== '/*') throw new Error('prod-server: only the /* rule of _headers is supported, found ' + line);
      continue;
    }
    const i = line.indexOf(':');
    out[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return out;
}
const isFile = (p) => stat(p).then(s => s.isFile(), () => false);

function serve(port) {
  let deployed = '';
  const headers = pagesHeaders();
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
    if (path.endsWith('.html')) {
      const to = path.replace(/(?:\/index)?\.html$/, m => (m === '/index.html' ? '/' : ''));
      res.writeHead(308, { location: to + url.search }).end();
      return;
    }
    if (path.endsWith('/')) path += 'index.html';
    let file = normalize(join(root, path));
    const rel = relative(root, file);
    if (rel.startsWith('..') || isAbsolute(rel)) { res.writeHead(403).end(); return; }
    let status = 200;
    if (!extname(file) && await isFile(file + '.html')) file += '.html';
    else if (path === '/_headers' || !(await isFile(file))) { file = join(root, '404.html'); status = 404; }
    let body = await readFile(file);
    if (path === '/sw.js') {
      const tag = deployed;
      if (tag) body = Buffer.from(body.toString('utf8').replace(/"version":"(\w+)"/, (_, v) => '"version":"' + v + '-' + tag + '"'));
    }
    res.writeHead(status, { ...headers, 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'public, max-age=0, must-revalidate' });
    res.end(body);
  } catch {
    res.writeHead(500).end();
  }
  }).listen(port, '127.0.0.1');
}

for (const p of ports.length ? ports : [4191]) serve(p);
