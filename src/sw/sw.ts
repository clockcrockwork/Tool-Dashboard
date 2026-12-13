/**
 * Service Worker（PWA、実装ガイド 7.2「オフラインで開く」「新しい版が届いたとき」, docs/lgd/p3.md「P3c」）.
 *
 * - Install: caches the app (the page, every script and style, the icons and the manifest; the list is written in at build
 *   time by `pwaPlugin` in vite.config.ts, replacing `__LGD_SW__`). A new version waits (no skipWaiting on its own): the
 *   page shows 「新しい版があります」 and only the user's 「再読み込み」 sends `skip-waiting` (勝手に再読み込みしない).
 * - Fetch: the page and the app's files come from the cache (the version stays whole, and it opens offline). The Japanese
 *   font has ~280 subsets (6.6 MB); they are not fetched ahead but kept when the page used them (`lgd-fonts`).
 *   Other requests (the network-backed widgets, other origins) are left to the browser.
 * - Activate: keeps this version and the one before it (a tab still open on the old version may load its lazy parts), and
 *   drops fonts the new version no longer has.
 *
 * No imports: the file is built as a classic script (`sw.js`).
 */
type Manifest = { version: string; precache: string[]; fonts: string[] };
declare const __LGD_SW__: Manifest;

const sw = globalThis as unknown as ServiceWorkerGlobalScope;
const M: Manifest = __LGD_SW__;
const PREFIX = 'lgd-app-';
const CACHE = PREFIX + M.version;
const FONTS = 'lgd-fonts';
const PAGE = 'index.html';
/**
 * The page asks for its scripts with `crossorigin` (an `Origin` header) and servers may answer `Vary: Origin`; the cached
 * copies were fetched by the worker without it. The files are the same either way.
 */
const MATCH: CacheQueryOptions = { ignoreVary: true };

const scope = (): string => sw.registration.scope;
const abs = (rel: string): string => new URL(rel, scope()).href;
let fontUrls: Set<string> | null = null;
const fontSet = (): Set<string> => (fontUrls ??= new Set(M.fonts.map(abs)));

sw.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(M.precache.map(u => new Request(abs(u), { cache: 'reload' })))));
});

sw.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // caches.keys() lists in the order they were made: keep this version and the newest older one.
    const apps = (await caches.keys()).filter(k => k.startsWith(PREFIX) && k !== CACHE);
    await Promise.all(apps.slice(0, -1).map(k => caches.delete(k)));
    const fc = await caches.open(FONTS);
    const keep = fontSet();
    await Promise.all((await fc.keys()).filter(r => !keep.has(r.url)).map(r => fc.delete(r)));
    // The first install takes the open page at once (its lazy parts then come from the cache too).
    await sw.clients.claim();
  })());
});

/**
 * The first visit used its fonts before this worker took the page: the page sends their addresses (`keep-fonts`) and they
 * are kept like the ones used later (only the app's own fonts).
 */
async function keepFonts(urls: unknown): Promise<void> {
  if (!Array.isArray(urls)) return;
  const c = await caches.open(FONTS);
  const own = fontSet();
  await Promise.all(urls.filter((u): u is string => typeof u === 'string' && own.has(u)).map(async (u) => {
    if (await c.match(u, MATCH)) return;
    const res = await fetch(u);
    if (res.ok) await c.put(u, res);
  }));
}

sw.addEventListener('message', (e) => {
  const data: unknown = e.data;
  if (!data || typeof data !== 'object') return;
  const msg = data as { type?: unknown; urls?: unknown };
  if (msg.type === 'skip-waiting') void sw.skipWaiting();
  else if (msg.type === 'keep-fonts') e.waitUntil(keepFonts(msg.urls).catch(() => undefined));
});

async function page(req: Request): Promise<Response> {
  const hit = await (await caches.open(CACHE)).match(abs(PAGE), MATCH);
  return hit ?? fetch(req);
}

async function font(req: Request): Promise<Response> {
  const c = await caches.open(FONTS);
  const hit = await c.match(req, MATCH);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await c.put(req, res.clone());
  return res;
}

sw.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== sw.location.origin || !req.url.startsWith(scope())) return;
  if (req.mode === 'navigate') {
    // Only the app's own page (the scope itself, index.html, with any ?query or #hash).
    const path = url.pathname;
    const root = new URL(scope()).pathname;
    if (path === root || path === root + PAGE) e.respondWith(page(req));
    return;
  }
  url.search = '';
  if (fontSet().has(url.href)) { e.respondWith(font(req)); return; }
  e.respondWith(caches.match(req, MATCH).then(hit => hit ?? fetch(req)));
});
