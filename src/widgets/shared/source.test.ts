/**
 * 外部の情報の取得と5つの状態（RSS・GitHub PR・今日は何の日で共通。仕様書 3章「状態」、review #7）: 代表 fixture —
 * 起動直後は取りに行かない、表示中だけ取得・更新、表示していない画面、取るものが変わる、古い応答を捨てる、unmount、もう一度.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { externalSource, sampleAdapter, type SourceAdapter } from './source';

const FETCH = 1000;
const REFRESH = 60_000;

function make(board: 'g0' | 'g1' = 'g0'): Dashboard {
  const d = new Dashboard({ store: memoryStore(), dataDefs: {}, now: () => Date.now(), setTimeout: () => 0 });
  d.ui.tour = -1;
  d.g.groups = [{ id: 'g0', n: 'ボード 1' }, { id: 'g1', n: 'ボード 2' }];
  d.g.off = { ...d.g.off, rss: false };
  d.g.place = { ...d.g.place, rss: board };
  return d;
}
function counting(ignoreAbort = false): SourceAdapter<string> & { calls: string[] } {
  const calls: string[] = [];
  const base = sampleAdapter((k: string) => 'v:' + k, FETCH);
  return {
    calls,
    fetch: (k, signal) => {
      calls.push(k);
      if (!ignoreAbort) return base.fetch(k, signal);
      return new Promise<string>(resolve => { setTimeout(() => { resolve('late:' + k); }, FETCH); });
    },
  };
}
const src = (refreshMs: number | null = REFRESH) => externalSource<string>({ initial: k => 'init:' + k, adapter: () => sampleAdapter(k => 'v:' + k, FETCH), refreshMs, empty: v => v === 'v:none' });
function mount<T>(fn: () => T): { v: T; unmount: () => void } {
  const scope = effectScope();
  const v = scope.run(fn) as T;
  return { v, unmount: () => { scope.stop(); } };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 10, 19, 10, 24, 36)); });
afterEach(() => { vi.useRealTimers(); });

describe('表示中だけ取得・更新する', () => {
  it('起動直後は見本が届いていて取りに行かない。状態は通常', async () => {
    const s = src();
    const d = make();
    const a = counting();
    const { v } = mount(() => s.use(d, 'rss', () => 'k', { adapter: a }));
    await vi.advanceTimersByTimeAsync(FETCH * 3);
    expect(a.calls).toEqual([]);
    expect(v.val).toBe('init:k');
    expect(s.state(d, 'rss')).toBe('ok');
  });

  it('古くなったら「更新中」を経て差し替える（表示中だけ）', async () => {
    const s = src();
    const d = make();
    const a = counting();
    const { v } = mount(() => s.use(d, 'rss', () => 'k', { adapter: a }));
    await vi.advanceTimersByTimeAsync(REFRESH);
    expect(a.calls).toEqual(['k']);
    expect(s.state(d, 'rss')).toBe('stale');
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(v.val).toBe('v:k');
    expect(s.state(d, 'rss')).toBe('ok');
  });

  it('表示していない画面では更新しない。表示されたときに古ければ取り直す', async () => {
    const s = src();
    const d = make('g1');
    const a = counting();
    mount(() => s.use(d, 'rss', () => 'k', { adapter: a }));
    await vi.advanceTimersByTimeAsync(REFRESH * 3);
    expect(a.calls).toEqual([]);
    d.g.place = { ...d.g.place, rss: 'g0' };
    await nextTick();
    expect(a.calls).toEqual(['k']);
  });

  it('未配置なら取らない。前面表示（一時利用）では取る', async () => {
    const s = src();
    const d = make();
    d.g.off = { ...d.g.off, rss: true };
    const a = counting();
    mount(() => s.use(d, 'rss', () => 'k', { adapter: a }));
    await vi.advanceTimersByTimeAsync(REFRESH * 2);
    expect(a.calls).toEqual([]);
    Object.assign(d.ui, { temp: 'rss', big: 'rss' });
    await nextTick();
    expect(a.calls).toEqual(['k']);
  });

  it('取るものが変わったら表示中は取り直し、届くまでは前の内容を出しておく', async () => {
    const s = src(null);
    const d = make();
    const a = counting();
    const key = ref('11-18');
    const { v } = mount(() => s.use(d, 'rss', () => key.value, { adapter: a }));
    key.value = '11-19';
    await nextTick();
    expect(a.calls).toEqual(['11-19']);
    expect(v).toMatchObject({ key: '11-18', val: 'init:11-18' });
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(v).toMatchObject({ key: '11-19', val: 'v:11-19' });
  });

  it('refresh が null（P4 まで）なら見本を取り直さない', async () => {
    const s = src(null);
    const d = make();
    const a = counting();
    mount(() => s.use(d, 'rss', () => 'k', { adapter: a }));
    await vi.advanceTimersByTimeAsync(REFRESH * 10);
    expect(a.calls).toEqual([]);
  });
});

describe('止める・古い応答・unmount', () => {
  it('取得中に画面を移ると止め、遅れて届いた応答は捨てる', async () => {
    const s = src();
    const d = make();
    const a = counting(true);
    const { v } = mount(() => s.use(d, 'rss', () => 'k', { adapter: a }));
    await vi.advanceTimersByTimeAsync(REFRESH);
    expect(s.state(d, 'rss')).toBe('stale');
    d.g.place = { ...d.g.place, rss: 'g1' };
    await nextTick();
    expect(s.state(d, 'rss')).toBe('ok');
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(v.val).toBe('init:k');
  });

  it('unmount で timer と取得を止める（そのあと何も取りに行かない）', async () => {
    const s = src();
    const d = make();
    const a = counting();
    const { unmount } = mount(() => s.use(d, 'rss', () => 'k', { adapter: a }));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(REFRESH * 3);
    expect(a.calls).toEqual([]);
  });

  it('同じ配置の内容は部品が作り直されても残る（runtime。保存はしない）', async () => {
    const s = src();
    const d = make();
    const first = mount(() => s.use(d, 'rss', () => 'k', { adapter: counting() }));
    await vi.advanceTimersByTimeAsync(REFRESH + FETCH);
    first.unmount();
    const second = mount(() => s.use(d, 'rss', () => 'k', { adapter: counting() }));
    expect(second.v.val).toBe('v:k');
  });
});

describe('5つの状態', () => {
  it('表示テストで決めた状態（失敗）は、更新で上書きしない', async () => {
    const s = src();
    const d = make();
    s.setState(d, 'err');
    mount(() => s.use(d, 'rss', () => 'k', { adapter: counting() }));
    await vi.advanceTimersByTimeAsync(REFRESH + FETCH);
    expect(s.state(d, 'rss')).toBe('err');
  });
  it('もう一度: 読み込み中 → 届いたら通常。空の内容なら空、失敗なら失敗', async () => {
    const s = src();
    const d = make();
    s.setState(d, 'err');
    s.retry(d, 'rss', 'k', { adapter: sampleAdapter(k => 'v:' + k, 1400) });
    expect(s.state(d, 'rss')).toBe('load');
    await vi.advanceTimersByTimeAsync(1400);
    expect(s.state(d, 'rss')).toBe('ok');
    expect(s.place(d, 'rss', 'k').val).toBe('v:k');
    s.retry(d, 'rss', 'none', { adapter: sampleAdapter(() => 'v:none', 10) });
    await vi.advanceTimersByTimeAsync(10);
    expect(s.state(d, 'rss')).toBe('empty');
    s.retry(d, 'rss', 'k', { adapter: { fetch: () => Promise.reject(new Error('net')) } });
    await vi.advanceTimersByTimeAsync(0);
    expect(s.state(d, 'rss')).toBe('err');
  });
  it('もう一度の応答は、そのあとに取るものが変わったら捨てる（review 2026-12-04 #26）', async () => {
    const s = src(null);
    const d = make();
    const key = ref('old');
    const { v } = mount(() => s.use(d, 'rss', () => key.value, { adapter: counting() }));
    s.setState(d, 'err');
    // 前のフィードで「もう一度」→ フィードを変える → 前の応答が先に届く.
    s.retry(d, 'rss', 'old', { adapter: sampleAdapter(k => 'retry:' + k, 500) });
    key.value = 'new';
    await nextTick();
    await vi.advanceTimersByTimeAsync(500);
    expect(v.val).not.toBe('retry:old');
    expect(s.state(d, 'rss')).toBe('load');
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(v.val).toBe('v:new');
    expect(s.state(d, 'rss')).toBe('ok');
  });
  it('もう一度の応答は、表示されなくなったあとには使わない', async () => {
    const s = src(null);
    const d = make();
    s.setState(d, 'err');
    s.retry(d, 'rss', 'k', { adapter: sampleAdapter(k => 'retry:' + k, 500) });
    d.g.place = { ...d.g.place, rss: 'g1' };
    await vi.advanceTimersByTimeAsync(500);
    expect(s.place(d, 'rss', 'k').val).toBe('init:k');
  });
  it('もう一度のあと表示を離れて戻ると、取り直して「読み込み中」のまま止まらない（review 2026-12-05 #26）', async () => {
    const s = src(null);
    const d = make();
    const a = counting();
    const { v } = mount(() => s.use(d, 'rss', () => 'k', { adapter: a }));
    s.setState(d, 'err');
    s.retry(d, 'rss', 'k', { adapter: sampleAdapter(k => 'retry:' + k, 500) });
    d.g.place = { ...d.g.place, rss: 'g1' };
    await nextTick();
    await vi.advanceTimersByTimeAsync(500);
    // The answer came while away: not used.
    expect(v.val).toBe('init:k');
    expect(a.calls).toEqual([]);
    // Back on the screen: fetched again, and it settles.
    d.g.place = { ...d.g.place, rss: 'g0' };
    await nextTick();
    expect(a.calls).toEqual(['k']);
    expect(s.state(d, 'rss')).toBe('load');
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(v.val).toBe('v:k');
    expect(s.state(d, 'rss')).toBe('ok');
  });
  it('戻って取り直している途中にまた離れても、次に戻ったとき取り直す（review 2026-12-06 #26）', async () => {
    const s = src(null);
    const d = make();
    const a = counting();
    const { v } = mount(() => s.use(d, 'rss', () => 'k', { adapter: a }));
    s.setState(d, 'err');
    s.retry(d, 'rss', 'k', { adapter: sampleAdapter(k => 'retry:' + k, 500) });
    d.g.place = { ...d.g.place, rss: 'g1' };
    await nextTick();
    await vi.advanceTimersByTimeAsync(500);
    // Back: the second fetch starts; away again before it ends (it is aborted).
    d.g.place = { ...d.g.place, rss: 'g0' };
    await nextTick();
    expect(a.calls).toEqual(['k']);
    d.g.place = { ...d.g.place, rss: 'g1' };
    await nextTick();
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(v.val).toBe('init:k');
    // Back again: fetched once more, and it settles (not left 「読み込み中」).
    d.g.place = { ...d.g.place, rss: 'g0' };
    await nextTick();
    expect(a.calls).toEqual(['k', 'k']);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(v.val).toBe('v:k');
    expect(s.state(d, 'rss')).toBe('ok');
  });
  it('戻って取り直している途中に別のフィードへ変え、その取得が失敗したら失敗を出す（review 2026-12-08 #26）', async () => {
    const s = src(null);
    const d = make();
    const key = ref('old');
    let fail = false;
    const calls: string[] = [];
    const base = sampleAdapter((k: string) => 'v:' + k, FETCH);
    const a: SourceAdapter<string> = { fetch: (k, signal) => { calls.push(k); return fail ? new Promise<string>((_r, rej) => { setTimeout(() => { rej(new Error('net')); }, FETCH); }) : base.fetch(k, signal); } };
    const { v } = mount(() => s.use(d, 'rss', () => key.value, { adapter: a }));
    s.setState(d, 'err');
    s.retry(d, 'rss', 'old', { adapter: sampleAdapter(k => 'retry:' + k, 500) });
    d.g.place = { ...d.g.place, rss: 'g1' };
    await nextTick();
    await vi.advanceTimersByTimeAsync(500);
    // Back: fetched again automatically; another feed is chosen before it ends, and that fetch fails.
    d.g.place = { ...d.g.place, rss: 'g0' };
    await nextTick();
    expect(calls).toEqual(['old']);
    fail = true;
    key.value = 'new';
    await nextTick();
    expect(calls).toEqual(['old', 'new']);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(s.state(d, 'rss')).toBe('err');
    expect(v.val).toBe('init:old');
    // From the failure, 「もう一度」 works.
    s.retry(d, 'rss', 'new', { adapter: sampleAdapter(k => 'retry:' + k, 500) });
    expect(s.state(d, 'rss')).toBe('load');
    await vi.advanceTimersByTimeAsync(500);
    expect(s.state(d, 'rss')).toBe('ok');
  });
  it('表示テストで決めた「読み込み中」は、取得の失敗で上書きしない', async () => {
    const s = src(null);
    const d = make();
    const key = ref('a');
    const a: SourceAdapter<string> = { fetch: () => new Promise<string>((_r, rej) => { setTimeout(() => { rej(new Error('net')); }, FETCH); }) };
    mount(() => s.use(d, 'rss', () => key.value, { adapter: a }));
    s.setState(d, 'load');
    key.value = 'b';
    await nextTick();
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(s.state(d, 'rss')).toBe('load');
  });
  it('取り直しの途中で部品を閉じても、作り直したとき取り直す（review 2026-12-06 #26）', async () => {
    const s = src(null);
    const d = make();
    s.setState(d, 'err');
    s.retry(d, 'rss', 'k', { adapter: sampleAdapter(k => 'retry:' + k, 500) });
    d.g.place = { ...d.g.place, rss: 'g1' };
    await vi.advanceTimersByTimeAsync(500);
    d.g.place = { ...d.g.place, rss: 'g0' };
    const a = counting();
    const first = mount(() => s.use(d, 'rss', () => 'k', { adapter: a }));
    await nextTick();
    expect(a.calls).toEqual(['k']);
    first.unmount();
    const b = counting();
    const { v } = mount(() => s.use(d, 'rss', () => 'k', { adapter: b }));
    await nextTick();
    expect(b.calls).toEqual(['k']);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(v.val).toBe('v:k');
    expect(s.state(d, 'rss')).toBe('ok');
  });
  it('離れている間に終わった「もう一度」は、戻ったとき（部品を作り直したときも）取り直す。失敗なら失敗', async () => {
    const s = src(null);
    const d = make();
    s.setState(d, 'err');
    s.retry(d, 'rss', 'k', { adapter: { fetch: () => Promise.reject(new Error('net')) } });
    d.g.place = { ...d.g.place, rss: 'g1' };
    await vi.advanceTimersByTimeAsync(0);
    expect(s.state(d, 'rss')).toBe('load');
    d.g.place = { ...d.g.place, rss: 'g0' };
    const failing: SourceAdapter<string> = { fetch: () => Promise.reject(new Error('net')) };
    const { unmount } = mount(() => s.use(d, 'rss', () => 'k', { adapter: failing }));
    await vi.advanceTimersByTimeAsync(0);
    expect(s.state(d, 'rss')).toBe('err');
    unmount();
  });
  it('状態は Dashboard ごと（ストーリーやテストの2つの Dashboard で混ざらない）', () => {
    const s = src();
    const a = make(), b = make();
    s.setState(a, 'empty');
    expect(s.state(b)).toBe('ok');
  });
});

describe('状態は置いた1個ごと（P3e）', () => {
  it('「もう一度」 of one RSS shows 読み込み中 and 失敗 on that one only; the display test sets every one', async () => {
    const s = src();
    const d = make();
    const id2 = d.addInstance('rss', 'g0') ?? '';
    expect(id2).toBe('rss#2');
    const failing: SourceAdapter<string> = { fetch: () => Promise.reject(new Error('x')) };
    s.retry(d, 'rss', 'k', { adapter: failing });
    s.place(d, id2, 'k');
    expect(s.state(d, 'rss')).toBe('load');
    expect(s.state(d, id2)).toBe('ok');
    await vi.advanceTimersByTimeAsync(0);
    expect(s.state(d, 'rss')).toBe('err');
    expect(s.state(d, id2)).toBe('ok');
    s.setState(d, 'empty');
    expect([s.state(d, 'rss'), s.state(d, id2), s.state(d)]).toEqual(['empty', 'empty', 'empty']);
  });
});
