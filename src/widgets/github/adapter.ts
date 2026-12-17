/**
 * GitHub PR の取得の境界. 見本: 一定時間後に `sample.ts` の見本が「届いた」ことにするだけ（接続の点で見本と示す。実際に取得
 * できたとは扱わない）。P4c: GitHub の REST API（`fetch` はここだけ、ESLint の G3）。トークンは `token.ts` から読み、
 * GitHub の API にだけ送る.
 */
import { sampleAdapter, type SourceAdapter } from '../shared/source';
import { failOf, GITHUB_API, GithubError, parsePulls, type Pr } from './github';
import { SAMPLE_PRS } from './sample';
import { readToken } from './token';

export type GithubAdapter = SourceAdapter<readonly Pr[]>;

export function sampleGithub(ms = 1100): GithubAdapter {
  return sampleAdapter(() => SAMPLE_PRS, ms);
}

/** The live side: `url` → rows. Rejects with a `GithubError` (its `kind` says why). */
export type PullsAdapter = Readonly<{ fetch: (url: string, signal: AbortSignal) => Promise<Pr[]> }>;

export const GITHUB_PULLS: PullsAdapter = {
  fetch: async (url, signal) => {
    // 取得の URL は `pullsUrl` が作る。ほかのホストへは送らない（トークンを付けるので念のため確かめる）.
    if (!url.startsWith(GITHUB_API + '/')) throw new GithubError('other');
    const token = readToken();
    const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (token) headers.Authorization = 'Bearer ' + token;
    let res: Response;
    try {
      res = await fetch(url, { signal, headers, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
    } catch (e) {
      if (signal.aborted) throw e;
      throw new GithubError('other');
    }
    if (!res.ok) {
      const h = (k: string): string | null => res.headers.get(k);
      throw failOf(res.status, h('x-ratelimit-remaining'), h('x-ratelimit-reset'), h('retry-after'), Date.now());
    }
    const rows = parsePulls(await res.json().catch(() => null));
    if (!rows) throw new GithubError('other');
    return rows;
  },
};

let pulls: PullsAdapter = GITHUB_PULLS;
export function currentPullsAdapter(): PullsAdapter {
  return pulls;
}
/** Tests and stories: replace the network side. */
export function setPullsAdapter(a: PullsAdapter | null): void {
  pulls = a ?? GITHUB_PULLS;
}
