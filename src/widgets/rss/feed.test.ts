/**
 * RSS の取り先（P4d）: 見本は外へ出ない・中継は表示中だけ取る・中継の URL とフィードの有無・中継の失敗とフィードごとの失敗・
 * オフライン。中継との境界（`adapter.ts`）は fetch を差し替えて確かめる.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { WIDGET_DATA } from '../index';
import { feedFailOf, RELAY_FEEDS, RELAY_HEADER, RelayError, type FeedsAdapter, type LiveFeed } from './adapter';
import { FD_RELAY, FEEDS_REFRESH_MS, feedFailText, useRss, whyText, type RssFeed } from './feed';
import { setRssState } from './status';
import { addSub, patchSub, type LiveSub } from './subs';

const FETCH = 500;
const T0 = Date.UTC(2026, 11, 17, 1, 0, 0);
const RELAY = 'https://relay.example.dev';
const ITEMS = [{ t: '記事', at: T0 - 60_000, u: 'https://a.example/1' }];

function make(): Dashboard {
  const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, now: () => Date.now(), setTimeout: () => 0 });
  d.ui.tour = -1;
  d.g.groups = [{ id: 'g0', n: 'ボード 1' }, { id: 'g1', n: 'ボード 2' }];
  d.g.off = { ...d.g.off, rss: false };
  d.g.place = { ...d.g.place, rss: 'g0' };
  return d;
}
type Fake = FeedsAdapter & { calls: { relay: string; subs: readonly LiveSub[] }[]; fail: RelayError | null; feeds: (subs: readonly LiveSub[]) => LiveFeed[] };
function fake(): Fake {
  const a: Fake = {
    calls: [], fail: null,
    feeds: subs => subs.map(s => ({ name: s.name, url: s.url, items: ITEMS, fail: null })),
    fetch: (relay, subs, signal) => new Promise<LiveFeed[]>((resolve, reject) => {
      a.calls.push({ relay, subs });
      const t = setTimeout(() => { if (a.fail) reject(a.fail); else resolve(a.feeds(subs)); }, FETCH);
      signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
    }),
  };
  return a;
}
const mount = (d: Dashboard, a: FeedsAdapter): RssFeed => effectScope().run(() => useRss(d, 'rss', a)) as RssFeed;
function sub(d: Dashboard, url: string, name = ''): number {
  const id = addSub(d, 'rss') ?? -1;
  patchSub(d, 'rss', id, { url, name });
  return id;
}
function live(d: Dashboard, relay = RELAY, feeds = ['https://a.example/rss']): void {
  d.setCfg('rss', 'fd', FD_RELAY);
  d.setCfg('rss', 'relay', relay);
  feeds.forEach((u, i) => { vi.setSystemTime(T0 + i); sub(d, u); });
  vi.setSystemTime(T0);
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('見本（既定）', () => {
  it('何も取りに行かない（フィードを足していても）', async () => {
    const d = make();
    sub(d, 'https://a.example/rss');
    const a = fake();
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH * 4);
    expect(a.calls).toEqual([]);
    expect([f.live.value, f.feeds.value, f.why.value]).toEqual([false, null, '']);
  });
});

describe('中継', () => {
  it('中継の URL が空なら「接続する」の空の状態。取りに行かない', async () => {
    const d = make();
    live(d, '');
    const a = fake();
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect([f.state.value, f.why.value, a.calls.length]).toEqual(['empty', 'norelay', 0]);
    expect(whyText('norelay', 'https://dash.example')[1]).toBe('接続する');
  });

  it('使えない中継の URL（http）は理由、フィードが無ければ「設定でフィードを足します」', async () => {
    const d = make();
    live(d, 'http://relay.example.dev', []);
    const a = fake();
    const f = mount(d, a);
    expect([f.state.value, f.why.value]).toEqual(['err', 'relayurl']);
    d.setCfg('rss', 'relay', RELAY);
    expect([f.state.value, f.why.value]).toEqual(['empty', 'nosubs']);
    sub(d, 'not a url');
    expect(f.why.value).toBe('nosubs');
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(a.calls).toHaveLength(0);
  });

  it('表示されたら中継から取り、届くまで読み込み中。30分たったら取り直す', async () => {
    const d = make();
    live(d, RELAY, ['https://a.example/rss', 'https://www.b.example/atom']);
    const a = fake();
    const f = mount(d, a);
    expect(a.calls).toEqual([{ relay: RELAY, subs: [{ name: 'a.example', url: 'https://a.example/rss' }, { name: 'b.example', url: 'https://www.b.example/atom' }] }]);
    expect(f.state.value).toBe('load');
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.state.value).toBe('ok');
    expect(f.feeds.value?.map(x => x.name)).toEqual(['a.example', 'b.example']);
    expect(f.last.value).toBe(T0 + FETCH);
    await vi.advanceTimersByTimeAsync(FEEDS_REFRESH_MS);
    expect(a.calls).toHaveLength(2);
  });

  it('表示していない画面では取らない', async () => {
    const d = make();
    d.g.place = { ...d.g.place, rss: 'g1' };
    live(d);
    const a = fake();
    mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH * 2);
    expect(a.calls).toHaveLength(0);
    d.go(1, false);
    expect(a.calls).toHaveLength(1);
  });

  it('フィードや中継を変えると、前の内容は出さずに取り直す', async () => {
    const d = make();
    live(d);
    const a = fake();
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH);
    sub(d, 'https://c.example/rss', 'C');
    expect([f.feeds.value, f.state.value]).toEqual([null, 'load']);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.feeds.value?.map(x => x.name)).toEqual(['a.example', 'C']);
    d.setCfg('rss', 'relay', 'https://other.example.dev');
    expect(f.feeds.value).toBeNull();
    expect(a.calls.at(-1)?.relay).toBe('https://other.example.dev');
  });

  it('中継の失敗: このページを許していない（ALLOWED_ORIGINS）・つながらない。成功すれば理由は消える', async () => {
    const d = make();
    live(d);
    const a = fake();
    a.fail = new RelayError('origin');
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect([f.state.value, f.why.value]).toEqual(['err', 'origin']);
    expect(whyText('origin', 'https://dash.example')[2]).toBe('中継の ALLOWED_ORIGINS に https://dash.example を入れます');
    a.fail = new RelayError('relay');
    f.retry();
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.why.value).toBe('relay');
    expect(whyText('relay', '')[1]).toBe('もう一度');
    a.fail = null;
    f.retry();
    await vi.advanceTimersByTimeAsync(FETCH);
    expect([f.state.value, f.why.value]).toEqual(['ok', '']);
  });

  it('フィードごとの失敗はそのフィードだけ（全体は ok）。記事が無くても失敗も無ければ空', async () => {
    const d = make();
    live(d, RELAY, ['https://a.example/rss', 'https://b.example/rss']);
    const a = fake();
    a.feeds = subs => subs.map((s, i) => ({ name: s.name, url: s.url, items: i ? [] : ITEMS, fail: i ? 'notfeed' : null }));
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.state.value).toBe('ok');
    expect(f.feeds.value?.[1]?.fail).toBe('notfeed');
    a.feeds = subs => subs.map(s => ({ name: s.name, url: s.url, items: [], fail: null }));
    f.retry();
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.state.value).toBe('empty');
  });

  it('オフライン: 取ったものがあればそのまま、無ければ理由。取りに行かない', async () => {
    const d = make();
    d.ui.online = false;
    live(d);
    const a = fake();
    const f = mount(d, a);
    expect([f.state.value, f.why.value, a.calls.length]).toEqual(['err', 'offline', 0]);
    d.ui.online = true;
    await vi.advanceTimersByTimeAsync(FETCH);
    d.ui.online = false;
    expect([f.state.value, f.why.value]).toEqual(['ok', '']);
  });

  it('表示テストの状態は中継から取るときにも当たる', () => {
    const d = make();
    live(d);
    const f = mount(d, fake());
    setRssState(d, 'empty');
    expect(f.state.value).toBe('empty');
    setRssState(d, 'err');
    expect(f.state.value).toBe('err');
  });

  it('文言: フィードの失敗ごと', () => {
    expect(feedFailText('url')).toBe('このフィードの URL は中継が使えません');
    expect(feedFailText('large')).toBe('フィードが大きすぎます（1MB まで）');
    expect(feedFailText('notfeed')).toContain('RSS・Atom');
    expect(feedFailText('upstream')).toBe('このフィードを取得できませんでした');
  });
});

describe('中継との境界（RELAY_FEEDS）', () => {
  const SUBS: LiveSub[] = [{ name: 'A', url: 'https://a.example/rss' }, { name: 'B', url: 'https://b.example/rss' }];
  const RSS = '<rss><channel><item><title>一つ目</title><link>/p/1</link></item></channel></rss>';
  type Reply = { status?: number; mark?: string | null; body?: string | Uint8Array<ArrayBuffer>; type?: string };
  function stub(reply: (url: string) => Reply | Error): { urls: string[]; inits: RequestInit[] } {
    const seen = { urls: [] as string[], inits: [] as RequestInit[] };
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      seen.urls.push(url);
      seen.inits.push(init);
      const r = reply(url);
      if (r instanceof Error) return Promise.reject(r);
      const headers = new Headers({ 'content-type': r.type ?? 'application/xml; charset=utf-8' });
      const mark = r.mark === undefined ? 'ok' : r.mark;
      if (mark !== null) headers.set(RELAY_HEADER, mark);
      return Promise.resolve(new Response(r.body ?? RSS, { status: r.status ?? 200, headers }));
    });
    return seen;
  }
  const signal = (): AbortSignal => new AbortController().signal;
  /** The host of the feed a relay request asks for. */
  const feedHost = (url: string): string => new URL(new URL(url).searchParams.get('url') ?? '').hostname;

  it('フィードごとに中継へ頼む（Cookie・Referrer を送らない）。リンクはフィードの URL から解決', async () => {
    const seen = stub(() => ({}));
    const got = await RELAY_FEEDS.fetch(RELAY + '/', SUBS, signal());
    expect(seen.urls).toEqual([RELAY + '/feed?url=https%3A%2F%2Fa.example%2Frss', RELAY + '/feed?url=https%3A%2F%2Fb.example%2Frss']);
    expect(seen.inits[0]).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
    expect(got).toEqual([
      { name: 'A', url: SUBS[0]?.url, items: [{ t: '一つ目', at: null, u: 'https://a.example/p/1' }], fail: null },
      { name: 'B', url: SUBS[1]?.url, items: [{ t: '一つ目', at: null, u: 'https://b.example/p/1' }], fail: null },
    ]);
  });

  it('フィードごとの失敗: 中継の答え（400・413・415・502）とフィードでない中身', async () => {
    expect([400, 413, 415, 502, 504].map(feedFailOf)).toEqual(['url', 'large', 'notfeed', 'upstream', 'upstream']);
    stub(url => (feedHost(url) === 'a.example' ? { status: 415, mark: 'notfeed' } : { body: '<html>x</html>' }));
    const got = await RELAY_FEEDS.fetch(RELAY, SUBS, signal());
    expect(got.map(g => g.fail)).toEqual(['notfeed', 'notfeed']);
    stub(() => ({ body: new Uint8Array(1024 * 1024 + 1) }));
    expect((await RELAY_FEEDS.fetch(RELAY, SUBS.slice(0, 1), signal()))[0]?.fail).toBe('large');
  });

  it('中継そのものの失敗は全体の失敗: 許していない（先に言う）・印が無い（中継でない）・道が違う・つながらない', async () => {
    stub(url => (feedHost(url) === 'a.example' ? new TypeError('Failed to fetch') : { status: 403, mark: 'origin' }));
    await expect(RELAY_FEEDS.fetch(RELAY, SUBS, signal())).rejects.toMatchObject({ kind: 'origin' });
    stub(() => ({ mark: null }));
    await expect(RELAY_FEEDS.fetch(RELAY, SUBS, signal())).rejects.toMatchObject({ kind: 'relay' });
    stub(() => ({ status: 404, mark: 'path' }));
    await expect(RELAY_FEEDS.fetch(RELAY, SUBS, signal())).rejects.toMatchObject({ kind: 'relay' });
    stub(() => new TypeError('Failed to fetch'));
    await expect(RELAY_FEEDS.fetch(RELAY, SUBS, signal())).rejects.toBeInstanceOf(RelayError);
  });

  it('止めたときは止めたことをそのまま返す', async () => {
    const c = new AbortController();
    c.abort();
    const abort = new DOMException('Aborted', 'AbortError');
    stub(() => abort);
    await expect(RELAY_FEEDS.fetch(RELAY, SUBS, c.signal)).rejects.toBe(abort);
  });
});
