/**
 * RSS の中継（relay/src/relay.ts）: 許すオリジンだけ・公開のホストだけ・リダイレクトの行き先も確かめる・1MB と時間の上限・
 * フィードに見えないものは返さない・必ず印を付ける.
 */
import { describe, expect, it, vi } from 'vitest';
import { allowedOrigins, handle, hostOk, LIMITS, looksLikeFeed, RELAY_MARK, targetOf, type Upstream } from './src/relay';

const ORIGIN = 'https://dash.example.org';
const ENV = { ALLOWED_ORIGINS: ORIGIN + ', http://localhost:5173' };
const RSS = '<?xml version="1.0"?><rss version="2.0"><channel><item><title>A</title></item></channel></rss>';
const feedReq = (target: string, origin: string | null = ORIGIN, method = 'GET'): Request =>
  new Request('https://relay.example.net/feed?url=' + encodeURIComponent(target), { method, headers: origin ? { Origin: origin } : {} });
const ok = (body: string, ct = 'application/rss+xml; charset=Shift_JIS'): Response => new Response(body, { status: 200, headers: { 'content-type': ct } });

describe('許すオリジン', () => {
  it('ALLOWED_ORIGINS を読む（* と壊れた値は使わない）', () => {
    expect([...allowedOrigins({ ALLOWED_ORIGINS: 'https://a.example.org/x, *  http://localhost:5173 nope' })]).toEqual(['https://a.example.org', 'http://localhost:5173']);
    expect(allowedOrigins({}).size).toBe(0);
  });

  it('許していないページ・Origin の無いリクエストは取りに行かない。理由はそのページに読める形で返す', async () => {
    const up = vi.fn<Upstream>();
    const r = await handle(feedReq('https://news.example.com/rss', 'https://evil.example.com'), ENV, up);
    expect([r.status, r.headers.get(RELAY_MARK), r.headers.get('access-control-allow-origin')]).toEqual([403, 'origin', 'https://evil.example.com']);
    expect((await handle(feedReq('https://news.example.com/rss', null), ENV, up)).status).toBe(403);
    // 空の設定では誰も使えない.
    expect((await handle(feedReq('https://news.example.com/rss'), {}, up)).status).toBe(403);
    expect(up).not.toHaveBeenCalled();
  });

  it('GET だけ。OPTIONS には答える。道は /feed', async () => {
    const up = vi.fn<Upstream>();
    expect((await handle(feedReq('https://news.example.com/rss', ORIGIN, 'OPTIONS'), ENV, up)).status).toBe(204);
    expect((await handle(feedReq('https://news.example.com/rss', ORIGIN, 'POST'), ENV, up)).status).toBe(405);
    const r = await handle(new Request('https://relay.example.net/other?url=x', { headers: { Origin: ORIGIN } }), ENV, up);
    expect([r.status, r.headers.get(RELAY_MARK)]).toEqual([404, 'path']);
    expect(up).not.toHaveBeenCalled();
  });
});

describe('取りに行く先', () => {
  it('公開のホスト名だけ', () => {
    for (const h of ['news.example.com', 'b.hatena.ne.jp', 'feeds.feedburner.com']) expect(hostOk(h)).toBe(true);
    for (const h of ['localhost', 'a.localhost', '127.0.0.1', '10.0.0.1', '[::1]', 'printer.local', 'db.internal', 'intranet', '0x7f000001', 'router.lan', 'x.arpa', '']) expect(hostOk(h)).toBe(false);
  });

  it('http・https、利用者名なし、ポートは 80/443 だけ', () => {
    expect(targetOf('https://news.example.com/rss')?.hostname).toBe('news.example.com');
    for (const u of [null, 'ftp://news.example.com/rss', 'file:///etc/passwd', 'https://u:p@news.example.com/', 'https://news.example.com:8080/', 'http://2130706433/', 'http://169.254.169.254/latest', 'javascript:alert(1)']) {
      expect(targetOf(u)).toBeNull();
    }
  });

  it('使えない URL は 400（取りに行かない）', async () => {
    const up = vi.fn<Upstream>();
    const r = await handle(feedReq('http://127.0.0.1/admin'), ENV, up);
    expect([r.status, r.headers.get(RELAY_MARK)]).toEqual([400, 'url']);
    expect(up).not.toHaveBeenCalled();
  });

  it('リダイレクトは行き先も確かめ、3回まで', async () => {
    const up = vi.fn<Upstream>((u) => {
      if (u.endsWith('/a')) return Promise.resolve(new Response(null, { status: 301, headers: { location: '/b' } }));
      if (u.endsWith('/b')) return Promise.resolve(new Response(null, { status: 302, headers: { location: 'http://10.0.0.5/secret' } }));
      return Promise.resolve(ok(RSS));
    });
    const r = await handle(feedReq('https://news.example.com/a'), ENV, up);
    expect([r.status, r.headers.get(RELAY_MARK)]).toEqual([400, 'url']);
    expect(up.mock.calls.map(c => c[0])).toEqual(['https://news.example.com/a', 'https://news.example.com/b']);
    // 送るのは redirect: manual・Cookie なし.
    expect(up.mock.calls[0]?.[1]).toMatchObject({ redirect: 'manual', method: 'GET' });
    const loop = vi.fn<Upstream>((u) => Promise.resolve(new Response(null, { status: 302, headers: { location: u + 'x' } })));
    expect((await handle(feedReq('https://news.example.com/r'), ENV, loop)).status).toBe(502);
    expect(loop).toHaveBeenCalledTimes(LIMITS.redirects + 1);
  });
});

describe('返すもの', () => {
  it('フィードはそのまま返す（文字コードを付けて、許したオリジンに）', async () => {
    const r = await handle(feedReq('https://news.example.com/rss'), ENV, () => Promise.resolve(ok(RSS)));
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('application/xml; charset=Shift_JIS');
    expect(r.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(r.headers.get(RELAY_MARK)).toBe('ok');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await r.text()).toBe(RSS);
  });

  it('フィードに見えない中身（HTML）は 415', async () => {
    const r = await handle(feedReq('https://news.example.com/'), ENV, () => Promise.resolve(ok('<!doctype html><html><body><rss>x</rss></body></html>', 'text/html')));
    expect([r.status, r.headers.get(RELAY_MARK)]).toEqual([415, 'notfeed']);
    expect(looksLikeFeed(new TextEncoder().encode('\uFEFF<feed xmlns="http://www.w3.org/2005/Atom">'))).toBe(true);
    expect(looksLikeFeed(new TextEncoder().encode('<?xml version="1.0"?><rdf:RDF>'))).toBe(true);
  });

  it('1MB を超えたら 413（長さの宣言でも、読んでいる途中でも）', async () => {
    const big = 'x'.repeat(LIMITS.bytes + 1);
    expect((await handle(feedReq('https://news.example.com/rss'), ENV, () => Promise.resolve(new Response(big, { headers: { 'content-length': String(big.length) } })))).status).toBe(413);
    const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode('<rss>' + big)); c.close(); } });
    expect((await handle(feedReq('https://news.example.com/rss'), ENV, () => Promise.resolve(new Response(stream)))).status).toBe(413);
  });

  it('取れない・時間切れは 502・504（元の状態は x-lgd-upstream-status）', async () => {
    const r = await handle(feedReq('https://news.example.com/rss'), ENV, () => Promise.resolve(new Response('no', { status: 404 })));
    expect([r.status, r.headers.get('x-lgd-upstream-status')]).toEqual([502, '404']);
    expect((await handle(feedReq('https://news.example.com/rss'), ENV, () => Promise.reject(new TypeError('down')))).status).toBe(502);
    const slow: Upstream = (_u, init) => new Promise((_res, rej) => { init.signal?.addEventListener('abort', () => rej(new Error('aborted'))); });
    const r2 = await handle(feedReq('https://news.example.com/rss'), ENV, slow, 30);
    expect([r2.status, r2.headers.get(RELAY_MARK)]).toEqual([504, 'timeout']);
  });
});
