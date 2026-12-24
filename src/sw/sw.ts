/**
 * Service Worker（PWA、実装ガイド 7.2「オフラインで開く」「新しい版が届いたとき」, docs/lgd/p3.md「P3c」）.
 *
 * - Install: caches the app (the page, every script and style, the icons and the manifest; the list is written in at build
 *   time by `pwaPlugin` in vite.config.ts, replacing `__LGD_SW__`). A new version waits (no skipWaiting on its own): the
 *   page shows 「新しい版があります」 and only the user's 「再読み込み」 sends `skip-waiting` (勝手に再読み込みしない).
 * - Fetch: the page and the app's files come from the cache (the version stays whole, and it opens offline). The Japanese
 *   font has ~280 subsets (6.6 MB); they are not fetched ahead but kept when the page used them (`lgd-fonts`).
 *   The local AI's parts (`assets/ai-*`: the WebLLM worker, wllama and its wasm, P4f) are only for who prepares the AI:
 *   not fetched ahead either, kept when used (`lgd-ai`; the AI then also loads offline). The model files themselves are
 *   kept by WebLLM / wllama (Cache Storage `webllm/*`, OPFS), not here.
 *   Other requests (the network-backed widgets, other origins) are left to the browser.
 * - Activate: keeps this version and the one before it (a tab still open on the old version may load its lazy parts), and
 *   drops fonts and AI parts the new version no longer has.
 *
 * No imports: the file is built as a classic script (`sw.js`).
 */
type Manifest = { version: string; precache: string[]; fonts: string[]; lazy: string[] };
declare const __LGD_SW__: Manifest;

const sw = globalThis as unknown as ServiceWorkerGlobalScope;
const M: Manifest = __LGD_SW__;
const PREFIX = 'lgd-app-';
const CACHE = PREFIX + M.version;
const FONTS = 'lgd-fonts';
const AI = 'lgd-ai';
/** The order the versions came in (`caches.keys()` is not in that order everywhere: WebKit lists them otherwise). */
const META = 'lgd-meta';
const ORDER_KEY = 'versions';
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
let aiUrls: Set<string> | null = null;
const aiSet = (): Set<string> => (aiUrls ??= new Set(M.lazy.map(abs)));

sw.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(M.precache.filter(u => u !== PAGE).map(fresh));
    await c.put(abs(PAGE), await pageCopy());
  })());
});

const fresh = (rel: string): Request => new Request(abs(rel), { cache: 'reload' });

/**
 * The page to keep. Cloudflare Pages answers `/index.html` with a redirect to `/`, and a browser refuses a redirected
 * response as the answer to a navigation (the page would not open again, online or offline): a copy without that mark is kept.
 */
async function pageCopy(): Promise<Response> {
  const res = await fetch(fresh(PAGE));
  if (!res.ok) throw new Error('lgd-sw: ' + PAGE + ' answered ' + String(res.status));
  return res.redirected ? new Response(await res.blob(), { headers: res.headers }) : res;
}

sw.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // Keep this version and the one before it (by the order they came in, written here).
    const meta = await caches.open(META);
    const order = await readOrder(meta);
    const before = order.filter(k => k !== CACHE).at(-1);
    const keep = new Set([CACHE, ...(before ? [before] : [])]);
    await Promise.all((await caches.keys()).filter(k => k.startsWith(PREFIX) && !keep.has(k)).map(k => caches.delete(k)));
    await meta.put(abs(ORDER_KEY), new Response(JSON.stringify([...keep].reverse())));
    for (const [name, own] of [[FONTS, fontSet()], [AI, aiSet()]] as const) {
      const c = await caches.open(name);
      await Promise.all((await c.keys()).filter(r => !own.has(r.url)).map(r => c.delete(r)));
    }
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

async function readOrder(meta: Cache): Promise<string[]> {
  try {
    const v: unknown = await (await meta.match(abs(ORDER_KEY)))?.json();
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : [];
  } catch { return []; }
}

async function page(req: Request): Promise<Response> {
  const hit = await (await caches.open(CACHE)).match(abs(PAGE), MATCH);
  return hit ?? fetch(req);
}

/** A part that is not fetched ahead: from the cache when kept, else fetched and kept (fonts, the AI's parts). */
async function kept(name: string, req: Request): Promise<Response> {
  const c = await caches.open(name);
  const hit = await c.match(req, MATCH);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await c.put(req, res.clone());
  return res;
}

/**
 * 共有の受け口（Web Share Target、P4g、manifest の `share_target`）: ほかのアプリの「共有」で届いた題・文・URL と画像1枚を
 * `lgd-share-in` に置き、ページを `?share-target=1` で開き直す。ページが読んだら消す（`src/widgets/share/target.ts`）。
 * どこにも送らない。画像は 20MB まで（受け渡しで送るときに長辺480pxに縮める）。
 */
const SHARE_IN = 'lgd-share-in';
const SHARE_IMG_MAX = 20 * 1024 * 1024;
async function sharedIn(req: Request): Promise<Response> {
  const field = (fd: FormData, k: string): string => { const v = fd.get(k); return typeof v === 'string' ? v.slice(0, 4000) : ''; };
  try {
    const fd = await req.formData();
    const f = fd.get('image');
    // Some browsers give the part as a Blob, or without its type: the name's extension tells it then.
    const name = f instanceof Blob && 'name' in f && typeof f.name === 'string' ? f.name.slice(0, 120) : '';
    const type = f instanceof Blob ? (f.type || (/\.(png|jpe?g|webp|gif|heic|avif)$/i.exec(name) ? 'image/' + (name.split('.').pop() ?? '').toLowerCase().replace('jpg', 'jpeg') : '')) : '';
    const img = f instanceof Blob && /^image\//.test(type) && f.size > 0 && f.size <= SHARE_IMG_MAX ? f : null;
    const c = await caches.open(SHARE_IN);
    await c.put(abs('__share-in/meta'), new Response(JSON.stringify({ title: field(fd, 'title'), text: field(fd, 'text'), url: field(fd, 'url'), name: img ? name : '', img: !!img })));
    if (img) await c.put(abs('__share-in/img'), new Response(img, { headers: { 'content-type': type } }));
    else await c.delete(abs('__share-in/img'));
  } catch { /* nothing kept: the page opens as usual */ }
  return Response.redirect(abs('./?share-target=1'), 303);
}

sw.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method === 'POST' && req.url.split('?')[0] === abs('share-target')) { e.respondWith(sharedIn(req)); return; }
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
  if (fontSet().has(url.href)) { e.respondWith(kept(FONTS, req)); return; }
  if (aiSet().has(url.href)) { e.respondWith(kept(AI, req)); return; }
  e.respondWith(caches.match(req, MATCH).then(hit => hit ?? fetch(req)));
});

/** OS の通知を押したとき（スマホの通知はここから出る、`src/app/runtime/notify.ts`）: 開いているアプリを前に出す。無ければ開く. */
sw.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const pages = (await sw.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(c => c.url.startsWith(scope()));
    const page = pages.find(c => c.visibilityState === 'visible') ?? pages[0];
    if (page) await page.focus();
    else await sw.clients.openWindow(scope());
  })());
});
