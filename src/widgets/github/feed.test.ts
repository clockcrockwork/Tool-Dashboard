/**
 * GitHub PR の取り先（P4c）: 見本は外へ出ない・GitHub は表示中だけ取る・リポジトリ・トークン・取れなかった理由・オフライン.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import type { PullsAdapter } from './adapter';
import { GithubError, type GithubFailKind, type Pr } from './github';
import { FD_GITHUB, PULLS_REFRESH_MS, useGithub, whyText, type GithubFeed } from './feed';
import { setGithubState } from './status';
import { clearToken, memoryTokenStore, saveToken, setTokenStore } from './token';

const FETCH = 500;
const T0 = Date.UTC(2026, 11, 16, 1, 0, 0);
const ROWS: Pr[] = [{ n: 3, t: '直す', st: 'Open' }, { n: 2, t: '足す', st: 'Merged' }];

function make(): Dashboard {
  const d = new Dashboard({ store: memoryStore(), dataDefs: {}, now: () => Date.now(), setTimeout: () => 0 });
  d.ui.tour = -1;
  d.g.groups = [{ id: 'g0', n: 'ボード 1' }, { id: 'g1', n: 'ボード 2' }];
  d.g.off = { ...d.g.off, github: false };
  d.g.place = { ...d.g.place, github: 'g0' };
  return d;
}
type Fake = PullsAdapter & { calls: string[]; fail: GithubFailKind | null; rows: Pr[] };
function fake(): Fake {
  const a: Fake = {
    calls: [], fail: null, rows: ROWS,
    fetch: (url, signal) => new Promise<Pr[]>((resolve, reject) => {
      a.calls.push(url);
      const t = setTimeout(() => { if (a.fail) reject(new GithubError(a.fail, a.fail === 'limit' ? T0 + 3600_000 : null)); else resolve(a.rows); }, FETCH);
      signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
    }),
  };
  return a;
}
function mount(d: Dashboard, a: PullsAdapter): GithubFeed {
  return effectScope().run(() => useGithub(d, 'github', a)) as GithubFeed;
}
const live = (d: Dashboard, repo = 'octo/x'): void => { d.setCfg('github', 'fd', FD_GITHUB); d.setCfg('github', 'repo', repo); };

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); setTokenStore(memoryTokenStore()); });
afterEach(() => { vi.useRealTimers(); });

describe('見本（既定）', () => {
  it('何も取りに行かない', async () => {
    const d = make();
    const a = fake();
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH * 4);
    expect(a.calls).toEqual([]);
    expect([f.live.value, f.rows.value]).toEqual([false, null]);
  });
});

describe('GitHub', () => {
  it('表示されたら取りに行き、届くまで読み込み中。10分たったら取り直す', async () => {
    const d = make();
    live(d);
    const a = fake();
    const f = mount(d, a);
    expect(a.calls).toEqual(['https://api.github.com/repos/octo/x/pulls?state=all&sort=updated&direction=desc&per_page=20']);
    expect(f.state.value).toBe('load');
    await vi.advanceTimersByTimeAsync(FETCH);
    expect([f.state.value, f.rows.value]).toEqual(['ok', ROWS]);
    expect(f.last.value).toBe(T0 + FETCH);
    await vi.advanceTimersByTimeAsync(PULLS_REFRESH_MS);
    expect(a.calls).toHaveLength(2);
  });

  it('表示していない画面では取らない', async () => {
    const d = make();
    d.g.place = { ...d.g.place, github: 'g1' };
    live(d);
    const a = fake();
    mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH * 2);
    expect(a.calls).toHaveLength(0);
    d.go(1, false);
    expect(a.calls).toHaveLength(1);
  });

  it('リポジトリが無い・形が違うあいだは取らずに理由（設定を開く）', async () => {
    const d = make();
    live(d, '');
    const a = fake();
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(a.calls).toHaveLength(0);
    expect([f.state.value, f.why.value]).toEqual(['err', 'repo']);
    expect(whyText('repo', null, false)[1]).toBe('設定を開く');
    d.setCfg('github', 'repo', '../etc');
    expect(f.why.value).toBe('repo');
    d.setCfg('github', 'repo', 'https://github.com/octo/y');
    expect(a.calls[0]).toContain('/repos/octo/y/pulls');
  });

  it('リポジトリを変えると、前のリポジトリの PR は出さずに取り直す', async () => {
    const d = make();
    live(d);
    const a = fake();
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH);
    d.setCfg('github', 'repo', 'octo/z');
    expect(f.rows.value).toBeNull();
    expect(f.state.value).toBe('load');
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.rows.value).toEqual(ROWS);
  });

  it('トークンを入れ直す・消すと取り直す（キーにトークンそのものは入らない）', async () => {
    const d = make();
    live(d);
    const a = fake();
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH);
    saveToken('ghp_' + 'a'.repeat(36));
    expect(a.calls).toHaveLength(2);
    expect(f.place.key).not.toContain('ghp_');
    await vi.advanceTimersByTimeAsync(FETCH);
    clearToken();
    expect(a.calls).toHaveLength(3);
  });

  it('取れなかった理由: トークン・見つからない・上限（戻る時刻）。成功すれば理由は消える', async () => {
    const d = make();
    live(d);
    const a = fake();
    a.fail = 'notfound';
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect([f.state.value, f.why.value]).toEqual(['err', 'notfound']);
    expect(whyText('notfound', null, false)[2]).toBe('非公開ならトークンが要ります');
    a.fail = 'auth';
    f.retry();
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.why.value).toBe('auth');
    a.fail = 'limit';
    f.retry();
    await vi.advanceTimersByTimeAsync(FETCH);
    expect([f.why.value, f.resetAt.value]).toEqual(['limit', T0 + 3600_000]);
    const back = new Date(T0 + 3600_000);
    const hm = String(back.getHours()) + ':' + String(back.getMinutes()).padStart(2, '0');
    expect(whyText('limit', T0 + 3600_000, false)).toEqual(['取得の回数の上限です', '', hm + 'に戻ります。トークンを入れると上限が上がります']);
    expect(whyText('limit', null, true)[2]).toBe('');
    a.fail = 'other';
    f.retry();
    await vi.advanceTimersByTimeAsync(FETCH);
    expect([f.state.value, f.why.value]).toEqual(['err', '']);
    a.fail = null;
    f.retry();
    await vi.advanceTimersByTimeAsync(FETCH);
    expect([f.state.value, f.why.value]).toEqual(['ok', '']);
  });

  it('回数の上限のあいだは、戻る時刻まで取りに行かない。トークンを入れ直せば取る（review 2026-12-16 #46）', async () => {
    const d = make();
    live(d);
    const a = fake();
    a.fail = 'limit';
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect([f.why.value, a.calls.length]).toEqual(['limit', 1]);
    // 10分ごとの取り直しも、オンラインに戻ったときも、戻る時刻（1時間後）までは送らない.
    await vi.advanceTimersByTimeAsync(PULLS_REFRESH_MS * 2 + FETCH);
    d.ui.online = false;
    await vi.advanceTimersByTimeAsync(FETCH);
    d.ui.online = true;
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(a.calls.length).toBe(1);
    expect(f.why.value).toBe('limit');
    // トークンを入れると、その上限で取りに行く.
    a.fail = null;
    saveToken('github_pat_' + 'f'.repeat(30));
    await vi.advanceTimersByTimeAsync(FETCH);
    expect([a.calls.length, f.state.value, f.why.value]).toEqual([2, 'ok', '']);
  });

  it('回数の上限は、戻る時刻を過ぎたら次の間隔で取り直す', async () => {
    const d = make();
    live(d);
    const a = fake();
    a.fail = 'limit';
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH);
    a.fail = null;
    await vi.advanceTimersByTimeAsync(3600_000 + PULLS_REFRESH_MS);
    expect(a.calls.length).toBe(2);
    expect([f.state.value, f.why.value]).toEqual(['ok', '']);
  });

  it('失敗しても次の間隔で取り直し、取れたら失敗を外す', async () => {
    const d = make();
    live(d);
    const a = fake();
    a.fail = 'other';
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.state.value).toBe('err');
    a.fail = null;
    await vi.advanceTimersByTimeAsync(PULLS_REFRESH_MS + FETCH);
    expect(f.state.value).toBe('ok');
  });

  it('オフライン: 取ったものがあればそのまま、無ければ理由（もう一度は出さない）。取りに行かない', async () => {
    const d = make();
    d.ui.online = false;
    live(d);
    const a = fake();
    const f = mount(d, a);
    expect([f.state.value, f.why.value]).toEqual(['err', 'offline']);
    expect(whyText('offline', null, false)[1]).toBe('');
    expect(a.calls).toHaveLength(0);
    d.ui.online = true;
    await vi.advanceTimersByTimeAsync(FETCH);
    d.ui.online = false;
    expect([f.state.value, f.why.value]).toEqual(['ok', '']);
  });

  it('PR が無いリポジトリは空', async () => {
    const d = make();
    live(d);
    const a = fake();
    a.rows = [];
    const f = mount(d, a);
    await vi.advanceTimersByTimeAsync(FETCH);
    expect(f.state.value).toBe('empty');
  });

  it('表示テストの状態は GitHub から取るときにも当たる', () => {
    const d = make();
    live(d);
    const f = mount(d, fake());
    setGithubState(d, 'stale');
    expect(f.state.value).toBe('load');
    setGithubState(d, 'empty');
    expect(f.state.value).toBe('empty');
  });
});
