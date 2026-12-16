import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { failOf, PR_ICON, parsePulls, prRows, pullsUrl, repoOf, tokenOk } from './github';
import { GITHUB_PULLS } from './adapter';
import { clearToken, memoryTokenStore, saveToken, setTokenStore, storageTokenStore, TOKEN_KEY_NAME } from './token';
import { SAMPLE_PRS } from './sample';
import { GITHUB_REFRESH_MS, githubSource, githubState, setGithubState } from './status';

describe('prRows（プロトタイプのマークアップの4行）', () => {
  it('番号・題名・状態と状態ごとの印', () => {
    const r = prRows(SAMPLE_PRS);
    expect(r.map(x => [x.num, x.t, x.st])).toEqual([
      ['#128', 'ページング修正', 'Open'], ['#127', 'ダークモード対応', 'Review'], ['#126', 'トースト通知追加', 'Draft'], ['#124', '依存関係更新', 'Merged'],
    ]);
    expect(r[0]?.icon).toBe(PR_ICON.Open);
    expect(PR_ICON.Open.cls).toBe('u-a1');
    expect(PR_ICON.Review).toMatchObject({ circles: [], cls: 'u-a2' });
    expect(PR_ICON.Draft.cls).toContain('gh-draft');
    expect(PR_ICON.Merged.circles).toEqual([[7, 6], [7, 18], [17, 12]]);
  });
  it('空', () => { expect(prRows([])).toEqual([]); });
});

describe('5つの状態（表示テスト）', () => {
  it('setGithubState で切り替え、Dashboard ごと。GitHub から取るときの間隔は 10 分（P4c）', () => {
    const d = new Dashboard({ store: memoryStore(), dataDefs: {} });
    expect(githubState(d)).toBe('ok');
    for (const st of ['load', 'stale', 'empty', 'err', 'ok'] as const) { setGithubState(d, st); expect(githubState(d)).toBe(st); }
    expect(GITHUB_REFRESH_MS).toBe(10 * 60_000);
    expect(githubSource.place(d, 'github', 'prs').val).toEqual(SAMPLE_PRS);
  });
});

describe('GitHub の REST API（P4c）', () => {
  afterEach(() => { vi.unstubAllGlobals(); setTokenStore(memoryTokenStore()); });
  const pull = (o: Record<string, unknown>): Record<string, unknown> => ({ number: 1, title: 't', state: 'open', draft: false, merged_at: null, requested_reviewers: [], requested_teams: [], ...o });

  it('リポジトリは owner/repo と github.com の URL を読む。URL の道を壊す文字は通さない', () => {
    expect(repoOf(' octo/hello-world ')).toBe('octo/hello-world');
    expect(repoOf('https://github.com/octo/hello.js.git')).toBe('octo/hello.js');
    expect(repoOf('https://github.com/octo/x/')).toBe('octo/x');
    for (const bad of ['', 'octo', 'octo/', '/x', 'a/b/c', '../x', 'octo/..', 'octo/.', 'oc to/x', 'octo/x?y', 'octo/x#y', '-octo/x', 'https://evil.example/octo/x', 42]) {
      expect(repoOf(bad)).toBeNull();
    }
    expect(pullsUrl('octo/x')).toBe('https://api.github.com/repos/octo/x/pulls?state=all&sort=updated&direction=desc&per_page=20');
  });

  it('応答 → 行: マージ済み・閉じただけは出さない・下書き・レビュー待ち・開いている。形が違えば null', () => {
    const rows = parsePulls([
      pull({ number: 9, title: '  直す\n  題名 ', merged_at: '2026-12-16T00:00:00Z', state: 'closed' }),
      pull({ number: 8, state: 'closed' }),
      pull({ number: 7, draft: true }),
      pull({ number: 6, requested_reviewers: [{ login: 'a' }] }),
      pull({ number: 5, requested_teams: [{ slug: 't' }] }),
      pull({ number: 4 }),
    ]);
    expect(rows).toEqual([
      { n: 9, t: '直す 題名', st: 'Merged' }, { n: 7, t: 't', st: 'Draft' }, { n: 6, t: 't', st: 'Review' }, { n: 5, t: 't', st: 'Review' }, { n: 4, t: 't', st: 'Open' },
    ]);
    expect(parsePulls({ message: 'Not Found' })).toBeNull();
    expect(parsePulls([pull({ number: -1 })])).toBeNull();
    expect(parsePulls([pull({ state: 'weird' })])).toBeNull();
    expect(parsePulls([pull({ title: 'x'.repeat(500) })])?.[0]?.t).toHaveLength(200);
  });

  it('取れなかった理由: 401・403 はトークン、404 は見つからない、429 と残り0の403 は上限（戻る時刻つき）', () => {
    expect(failOf(401, null, null).kind).toBe('auth');
    expect(failOf(403, '12', null).kind).toBe('auth');
    expect(failOf(404, null, null).kind).toBe('notfound');
    expect(failOf(403, '0', '1765850000')).toMatchObject({ kind: 'limit', resetAt: 1765850000000 });
    expect(failOf(429, null, null)).toMatchObject({ kind: 'limit', resetAt: null });
    expect(failOf(502, null, null).kind).toBe('other');
    // 二次的な回数の上限: 403 と retry-after（秒）。戻る時刻は retry-after から.
    expect(failOf(403, '40', '1765850000', '60', 1_000_000)).toMatchObject({ kind: 'limit', resetAt: 1_060_000 });
    expect(failOf(403, null, null, 'soon', 1_000_000).kind).toBe('auth');
    expect(tokenOk('ghp_' + 'a'.repeat(36))).toBe(true);
    expect(tokenOk('github_pat_' + 'A1_'.repeat(20))).toBe(true);
    for (const bad of ['', 'short', 'ghp_aaaa aaaa aaaa aaaa aaaa', 'ghp_' + 'a'.repeat(36) + '\nX-Evil: 1']) expect(tokenOk(bad)).toBe(false);
  });

  it('取得: GitHub の API にだけ、トークンは Authorization で送る（無ければ付けない）。cookie と参照元は送らない', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(new Response(JSON.stringify([pull({ number: 3 })]), { status: 200 }));
    });
    const ac = new AbortController();
    expect(await GITHUB_PULLS.fetch(pullsUrl('octo/x'), ac.signal)).toEqual([{ n: 3, t: 't', st: 'Open' }]);
    expect(calls[0]?.init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect((calls[0]?.init.headers as Record<string, string>).Authorization).toBeUndefined();
    saveToken('ghp_' + 'b'.repeat(36));
    await GITHUB_PULLS.fetch(pullsUrl('octo/x'), ac.signal);
    expect((calls[1]?.init.headers as Record<string, string>).Authorization).toBe('Bearer ghp_' + 'b'.repeat(36));
    // ほかのホストへは送らない.
    await expect(GITHUB_PULLS.fetch('https://evil.example/repos/octo/x/pulls', ac.signal)).rejects.toMatchObject({ kind: 'other' });
    expect(calls).toHaveLength(2);
  });

  it('取得: HTTP の失敗と形の違う応答は理由つきで断る', async () => {
    let res = new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1765850000' } });
    vi.stubGlobal('fetch', () => Promise.resolve(res));
    const ac = new AbortController();
    await expect(GITHUB_PULLS.fetch(pullsUrl('octo/x'), ac.signal)).rejects.toMatchObject({ kind: 'limit', resetAt: 1765850000000 });
    res = new Response('{"x":1}', { status: 200 });
    await expect(GITHUB_PULLS.fetch(pullsUrl('octo/x'), ac.signal)).rejects.toMatchObject({ kind: 'other' });
  });

  it('トークンは端末の入れ物（lgd.rt:gh）にだけ置く。消せる', () => {
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
    setTokenStore(storageTokenStore(s));
    saveToken('  ghp_' + 'c'.repeat(36) + ' ');
    expect([...m.entries()]).toEqual([[TOKEN_KEY_NAME, 'ghp_' + 'c'.repeat(36)]]);
    clearToken();
    expect(m.size).toBe(0);
  });
});
