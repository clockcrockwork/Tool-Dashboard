/**
 * GitHub PR (github) — 状態アイコン付きの行（仕様書 3章）. プロトタイプはマークアップに4行を直接書いているので、その行を
 * 番号・題名・状態のデータにし、状態ごとの印（色・形）を表にした。
 */
import { z } from 'zod';

export type PrState = 'Open' | 'Review' | 'Draft' | 'Merged';
export type Pr = Readonly<{ n: number; t: string; st: PrState }>;

/** The line icon of a state: circles (cx, cy), the path, its colour and whether the line is dashed (下書き). */
export type PrIcon = Readonly<{ circles: readonly (readonly [number, number])[]; d: string; cls: string }>;

const BRANCH: readonly (readonly [number, number])[] = [[7, 6], [7, 18], [17, 18]];
export const PR_ICON: Readonly<Record<PrState, PrIcon>> = {
  Open: { circles: BRANCH, d: 'M7 8v8M17 16v-6a3 3 0 0 0-3-3h-2', cls: 'u-a1' },
  Review: { circles: [], d: 'M12 4l9 16H3zM12 10v4.5M12 17.4v.2', cls: 'u-a2' },
  Draft: { circles: BRANCH, d: 'M7 8v8M17 16v-6a3 3 0 0 0-3-3h-2', cls: 'u-mut gh-draft' },
  Merged: { circles: [[7, 6], [7, 18], [17, 12]], d: 'M7 8v8M7 8c0 3 3 4 8 4', cls: 'u-mut' },
};

export type PrRow = { key: number; num: string; t: string; st: PrState; icon: PrIcon };

export function prRows(prs: readonly Pr[]): PrRow[] {
  return prs.map(p => ({ key: p.n, num: '#' + String(p.n), t: p.t, st: p.st, icon: PR_ICON[p.st] }));
}

// ---------------------------------------------------------------- P4c: GitHub の REST API から取る（docs/lgd/p4.md「P4c GitHub PR」）

/** 取得先（固定。トークンはここにだけ送る。設定では変えない）. */
export const GITHUB_API = 'https://api.github.com';
/** 1回の取得で読む数（閉じただけの PR を除いてから、置いた大きさに入る分を出す）. */
export const PULLS_PER_PAGE = 20;

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * 設定「リポジトリ」→ `owner/repo`（読めなければ null）. GitHub の URL（`http(s)://`・`www.` の有無、`.git`、そのあとの道・`?`・`#`。
 * PR の URL `github.com/owner/repo/pull/3` など）からも owner と名前を取り出す（review 2026-12-16 #46）。
 * URL の道に入る値なので、GitHub の名前に使える文字だけを通す（`.`・`..` だけの名前も通さない）.
 */
export function repoOf(raw: unknown): string | null {
  let t = typeof raw === 'string' ? raw.trim() : '';
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#]+)\/([^/?#]+?)(?:\.git)?(?:[/?#].*)?$/i.exec(t);
  if (m) t = (m[1] ?? '') + '/' + (m[2] ?? '');
  const [owner = '', name = '', ...rest] = t.split('/');
  if (rest.length || !OWNER.test(owner) || !NAME.test(name) || name === '.' || name === '..') return null;
  return owner + '/' + name;
}

/** 1回の取得の URL（更新の新しい順、開いているものも閉じたものも）. */
export function pullsUrl(repo: string): string {
  return GITHUB_API + '/repos/' + repo + '/pulls?state=all&sort=updated&direction=desc&per_page=' + String(PULLS_PER_PAGE);
}

const PULL = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  state: z.enum(['open', 'closed']),
  draft: z.boolean().optional(),
  merged_at: z.string().nullable().optional(),
  requested_reviewers: z.array(z.unknown()).optional(),
  requested_teams: z.array(z.unknown()).optional(),
});
const PULLS = z.array(PULL).max(100);
const TITLE_MAX = 200;

/**
 * GitHub の応答 → 行（形が違えば null）. マージ済み → Merged、閉じただけ → 出さない、下書き → Draft、レビューを頼んでいる →
 * Review、ほか → Open（見本の4つの印と同じ）.
 */
export function parsePulls(raw: unknown): Pr[] | null {
  const r = PULLS.safeParse(raw);
  if (!r.success) return null;
  const out: Pr[] = [];
  for (const p of r.data) {
    const t = p.title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);
    if (p.merged_at) { out.push({ n: p.number, t, st: 'Merged' }); continue; }
    if (p.state === 'closed') continue;
    const review = (p.requested_reviewers?.length ?? 0) + (p.requested_teams?.length ?? 0) > 0;
    out.push({ n: p.number, t, st: p.draft ? 'Draft' : review ? 'Review' : 'Open' });
  }
  return out;
}

/**
 * 取れなかった理由（P4c）: `auth` トークンを使えない（401・403）、`notfound` 見つからない（404。非公開ならトークンが要る）、
 * `limit` 回数の上限（429、または残りが0の403）、`other` それ以外（通信・5xx・形の違う応答）.
 */
export type GithubFailKind = 'auth' | 'notfound' | 'limit' | 'other';
export class GithubError extends Error {
  constructor(readonly kind: GithubFailKind, readonly resetAt: number | null = null) {
    super('github ' + kind);
  }
}

/** 戻る時刻として信じる長さ（これより先・過去の値は分からないとする。壊れた値で「NaN:NaN」と出さない）. */
const RESET_WITHIN_MS = 24 * 60 * 60 * 1000;

/**
 * HTTP の答え → 理由（`remaining`・`reset` は `x-ratelimit-*` の値、`retryAfter` は `retry-after` の秒数、`now` はいまの時刻）.
 * 403 に `retry-after` が付くのは二次的な回数の上限（短い間に取りすぎ）で、トークンの問題ではない。戻る時刻は、いまから
 * 1日以内の値だけ使う.
 */
export function failOf(status: number, remaining: string | null, reset: string | null, retryAfter: string | null, now: number): GithubError {
  const within = (t: number): number | null => (t > now && t <= now + RESET_WITHIN_MS ? t : null);
  const at = reset !== null && /^\d{1,12}$/.test(reset) ? within(Number(reset) * 1000) : null;
  const after = retryAfter !== null && /^\d{1,12}$/.test(retryAfter) ? within(now + Number(retryAfter) * 1000) : null;
  const secondary = retryAfter !== null && /^\d{1,12}$/.test(retryAfter);
  if (status === 429 || (status === 403 && (remaining === '0' || secondary))) return new GithubError('limit', after ?? at);
  if (status === 401 || status === 403) return new GithubError('auth');
  if (status === 404) return new GithubError('notfound');
  return new GithubError('other');
}

/** トークンとして受け付ける形（GitHub のトークンは英数字と `_`）. 中身は確かめない（取得の答えで分かる）. */
export function tokenOk(raw: string): boolean {
  return /^[A-Za-z0-9_]{20,255}$/.test(raw.trim());
}
