/**
 * 中継（P4d の RSS、P4g の受け渡し。受け渡しの部屋は `share.ts`）。以下は RSS の中継（P4d、docs/lgd/p4.md「P4d RSS」、利用者の決定 2026-12-15: このリポジトリに同梱し、各自が Cloudflare Workers に
 * デプロイする）. ブラウザから直接読めない（CORS の無い）フィードを、ダッシュボードの代わりに取って返す。
 *
 * `GET <中継>/feed?url=<フィードの URL>` → フィードの中身（XML）そのもの。読むのはダッシュボードの側（`src/widgets/rss/xml.ts`）。
 *
 * 誰でも使える公開のプロキシにしない（利用者の決定 2026-12-17: 許すオリジン＋制限）:
 * - `ALLOWED_ORIGINS`（自分のダッシュボードのオリジン、`,` 区切り）からのリクエストだけ取る。空なら何も取らない。`*` は使えない。
 * - 取りに行くのは http・https の公開のホスト名だけ（IP アドレス・localhost・`.local` などの内向きの名前・ドットの無い名前・
 *   80/443 以外のポート・利用者名つきは断る）。リダイレクトは3回まで、行き先も同じく確かめる。
 * - 1MB まで、8秒まで。フィード（RSS・Atom・RDF）に見えない中身（HTML など）は返さない。Cookie・認証は送らない。
 *
 * 応答には必ず印 `x-lgd-relay` を付ける（ダッシュボードが、中継からの応答か、中継が断った理由を見分ける）.
 */

import { iceServersOf, roomOf, tagOk, type RoomNamespace } from './share';

export { ShareRoom } from './share';

/** `ROOMS`: the share rooms (Durable Objects, P4g); `ICE_SERVERS`: the STUN servers for direct connections. */
export type Env = Readonly<{ ALLOWED_ORIGINS?: string; ROOMS?: RoomNamespace; ICE_SERVERS?: string }>;
/** The upstream fetch (tests replace it). */
export type Upstream = (url: string, init: RequestInit) => Promise<Response>;

export const RELAY_MARK = 'x-lgd-relay';
export const LIMITS = Object.freeze({ bytes: 1024 * 1024, ms: 8000, redirects: 3 });
const USER_AGENT = 'LGD-Relay/1 (RSS relay for a personal dashboard)';
const ACCEPT = 'application/rss+xml, application/atom+xml, application/rdf+xml;q=0.9, application/xml;q=0.8, text/xml;q=0.8, */*;q=0.1';

/** `ALLOWED_ORIGINS` → origins (`https://host[:port]`); invalid entries and `*` are ignored. */
export function allowedOrigins(env: Env): Set<string> {
  const out = new Set<string>();
  for (const raw of (env.ALLOWED_ORIGINS ?? '').split(/[\s,]+/)) {
    if (!raw || raw === '*') continue;
    try {
      const u = new URL(raw);
      if ((u.protocol === 'https:' || u.protocol === 'http:') && u.origin !== 'null') out.add(u.origin);
    } catch { /* ignored */ }
  }
  return out;
}

const INNER = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|private|arpa|test|invalid|example)$/i;

/** A public host name: not an IP address, not an inner name, has a dot. */
export function hostOk(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (!h || !h.includes('.') || h.startsWith('[') || h.includes(':')) return false;
  if (/^[\d.]+$/.test(h) || /^0x/i.test(h)) return false;
  return !INNER.test(h) && /^[a-z0-9.-]+$/.test(h);
}

/** フィードの URL として取りに行ってよいか（よければ URL、だめなら null）. */
export function targetOf(raw: string | null): URL | null {
  if (!raw || raw.length > 2000) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    if (u.port && u.port !== '80' && u.port !== '443') return null;
    return hostOk(u.hostname) ? u : null;
  } catch {
    return null;
  }
}

/** The first bytes look like a feed (XML with `<rss`, `<feed` or `<rdf:RDF`), not an HTML page. */
export function looksLikeFeed(head: Uint8Array): boolean {
  const s = new TextDecoder('latin1').decode(head).replace(/^\uFEFF/, '').replace(/^\u00EF\u00BB\u00BF/, '');
  const i = s.search(/<(?:rss|feed|rdf:RDF)\b/i);
  if (i < 0) return false;
  const html = s.search(/<(?:!doctype\s+html|html)\b/i);
  return html < 0 || html > i;
}

function headers(mark: string, origin: string | null, extra: Record<string, string> = {}): Headers {
  const h = new Headers({
    [RELAY_MARK]: mark,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    ...extra,
  });
  if (origin) {
    h.set('Access-Control-Allow-Origin', origin);
    h.set('Access-Control-Expose-Headers', RELAY_MARK);
    h.set('Vary', 'Origin');
  }
  return h;
}

const reply = (status: number, mark: string, origin: string | null, body: BodyInit | null = null, extra: Record<string, string> = {}): Response =>
  new Response(body, { status, headers: headers(mark, origin, extra) });

/** Reads at most `max` bytes; null when there are more. */
async function readCapped(res: Response, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const len = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(len) && len > max) return null;
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { await reader.cancel().catch(() => undefined); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out;
}

/** The upstream charset, when it is a plain name. */
function charsetOf(contentType: string | null): string {
  const c = /charset\s*=\s*"?([\w.:-]{1,40})/i.exec(contentType ?? '')?.[1];
  return c ? '; charset=' + c : '';
}

/** Handles one request. `upstream` is `fetch` in the Worker; `ms` the time limit (tests shorten it). */
export async function handle(req: Request, env: Env, upstream: Upstream = (u, i) => fetch(u, i), ms: number = LIMITS.ms): Promise<Response> {
  const origin = req.headers.get('Origin');
  const allowed = allowedOrigins(env);
  // 許していないページ: 何も取らない。理由はそのページにだけ読めるように返す（中身は無い）.
  if (!origin || !allowed.has(origin)) return reply(403, 'origin', origin);
  if (req.method === 'OPTIONS') return reply(204, 'ok', origin, null, { 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' });
  if (req.method !== 'GET') return reply(405, 'method', origin, null, { Allow: 'GET, OPTIONS' });
  const url = new URL(req.url);
  if (url.pathname.endsWith('/share/ice')) {
    return reply(200, 'ok', origin, JSON.stringify({ iceServers: iceServersOf(env.ICE_SERVERS) }), { 'Content-Type': 'application/json' });
  }
  const room = roomOf(url.pathname);
  if (room) {
    // 受け渡しの部屋（WebSocket）: 部屋ごとの Durable Object へ渡す.
    if (!env.ROOMS) return reply(501, 'share', origin);
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return reply(426, 'upgrade', origin);
    if (!tagOk(url.searchParams.get('d'))) return reply(400, 'tag', origin);
    const inner = new URL('https://room/' + room.kind);
    inner.searchParams.set('k', room.kind);
    inner.searchParams.set('d', url.searchParams.get('d') ?? '');
    return env.ROOMS.get(env.ROOMS.idFromName(room.kind + ':' + room.name)).fetch(new Request(inner, req));
  }
  if (!url.pathname.endsWith('/feed')) return reply(404, 'path', origin);
  let target = targetOf(url.searchParams.get('url'));
  if (!target) return reply(400, 'url', origin);

  const signal = AbortSignal.timeout(ms);
  let res: Response;
  try {
    for (let hop = 0; ; hop++) {
      res = await upstream(target.toString(), {
        // Cookie・認証は持たない（Workers の fetch は credentials を受け付けず、送るものも無い）.
        method: 'GET', redirect: 'manual', signal,
        headers: { 'User-Agent': USER_AGENT, Accept: ACCEPT },
      });
      if (res.status < 300 || res.status >= 400 || res.status === 304) break;
      const next = targetOf(res.headers.get('location') ? new URL(res.headers.get('location') ?? '', target).toString() : null);
      await res.body?.cancel().catch(() => undefined);
      if (!next) return reply(400, 'url', origin);
      if (hop + 1 > LIMITS.redirects) return reply(502, 'redirects', origin);
      target = next;
    }
  } catch {
    return reply(signal.aborted ? 504 : 502, signal.aborted ? 'timeout' : 'upstream', origin);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return reply(502, 'upstream', origin, null, { 'x-lgd-upstream-status': String(res.status) });
  }
  let body: Uint8Array<ArrayBuffer> | null;
  try {
    body = await readCapped(res, LIMITS.bytes);
  } catch {
    return reply(signal.aborted ? 504 : 502, signal.aborted ? 'timeout' : 'upstream', origin);
  }
  if (!body) return reply(413, 'large', origin);
  if (!looksLikeFeed(body.subarray(0, 1024))) return reply(415, 'notfeed', origin);
  return reply(200, 'ok', origin, body, {
    'Content-Type': 'application/xml' + charsetOf(res.headers.get('content-type')),
    'Cache-Control': 'private, max-age=300',
  });
}

export default {
  fetch: (req: Request, env: Env): Promise<Response> => handle(req, env),
};
