/**
 * GitHub PR の取り先（P4c、docs/lgd/p4.md「P4c GitHub PR」）. 設定「データ」で 見本（既定）・GitHub を選ぶ。
 *
 * - 見本: 今までどおり（未接続の輪。何も外へ送らない。`status.ts` の `githubSource`）。
 * - GitHub: 設定「リポジトリ」（owner/repo）の PR を、GitHub の REST API から取る。取得・更新は共通の仕組み
 *   （`../shared/source.ts`: 表示中だけ・古ければ取り直す・止めたら古い応答を捨てる・「もう一度」）。
 * - トークンは `token.ts`（この端末にだけ置く）。公開のリポジトリはトークン無しでも取れる（回数の上限が低い）。
 * - 取った内容は端末に残さない（非公開のリポジトリの題名を残さないため）。再読み込みのあとは読み込み中から.
 */
import { computed, ref, type ComputedRef } from 'vue';
import { REGISTRY } from '../../app/registry/registry';
import type { Dashboard } from '../../app/store/store';
import { externalSource, type SourcePlace } from '../shared/source';
import type { WxState } from '../weather/weather';
import { currentPullsAdapter, type PullsAdapter } from './adapter';
import { GithubError, pullsUrl, repoOf, type Pr } from './github';
import { githubToken } from './token';

export const FD_SAMPLE = '見本';
export const FD_GITHUB = 'GitHub';

const every = REGISTRY.github?.refresh?.every;
/** 取り直す間隔（登録の `refresh`）. */
export const PULLS_REFRESH_MS = (typeof every === 'number' ? every : 10 * 60) * 1000;

/**
 * 取得のキー: リポジトリ・取得の URL・トークンの版（トークンそのものは入れない）. URL が空なら取らない
 * （見本・オフライン・リポジトリが無い）.
 */
const SEP = '\n';
const keyOf = (repo: string, url: string, ver: number): string => repo + SEP + url + SEP + String(ver);
const repoOfKey = (key: string): string => key.split(SEP)[0] ?? '';
const urlOfKey = (key: string): string => key.split(SEP)[1] ?? '';

/** GitHub から取るときの取り先（置いた1個ごと）. 取った内容は端末に残さないので、始めは無し（すぐ取る）. */
export const pullsSource = externalSource<readonly Pr[] | null>({
  initial: () => null,
  // 取得は置いた1個ごとの `use`・`retry` に渡す（取れなかった理由を残すため）.
  adapter: () => ({ fetch: () => Promise.reject(new Error('no pulls adapter')) }),
  refreshMs: PULLS_REFRESH_MS,
  empty: v => !!v && v.length === 0,
  initialAt: () => 0,
  skip: key => !urlOfKey(key),
});

/** Why nothing can be shown now: offline, no repository, or the reason of the last failure. '' otherwise. */
export type GithubWhy = '' | 'offline' | 'repo' | 'auth' | 'notfound' | 'limit';

export type GithubFeed = Readonly<{
  live: ComputedRef<boolean>;
  place: SourcePlace<readonly Pr[] | null>;
  /** The rows of the repository set now (null: none yet). */
  rows: ComputedRef<readonly Pr[] | null>;
  state: ComputedRef<WxState>;
  why: ComputedRef<GithubWhy>;
  /** When the shown rows were fetched (null: none). */
  last: ComputedRef<number | null>;
  /** 回数の上限が戻る時刻（`limit` のとき。分からなければ null）. */
  resetAt: ComputedRef<number | null>;
  retry: () => void;
}>;

/** The failure's text for `why` ([message, action, sub]; 「設定を開く」 opens the settings). */
export function whyText(why: Exclude<GithubWhy, ''>, resetAt: number | null, hasToken: boolean): readonly [string, string, string] {
  const hm = (t: number): string => { const x = new Date(t); return String(x.getHours()) + ':' + String(x.getMinutes()).padStart(2, '0'); };
  switch (why) {
    case 'offline': return ['オフラインです', '', 'つながると取得します'];
    case 'repo': return ['リポジトリを入れてください', '設定を開く', 'owner/repo の形で入れます'];
    case 'auth': return ['トークンを使えません', '設定を開く', '期限切れか、このリポジトリを読む権限がありません'];
    case 'notfound': return ['リポジトリが見つかりません', '設定を開く', hasToken ? '名前と、トークンの権限を確かめてください' : '非公開ならトークンが要ります'];
    case 'limit': return ['取得の回数の上限です', '', (resetAt ? hm(resetAt) + 'に戻ります。' : '') + (hasToken ? '' : 'トークンを入れると上限が上がります')];
  }
}

/**
 * While the widget is mounted: fetches and refreshes the PRs of its repository while it is shown (GitHub only). `adapter`
 * replaces the network side (tests).
 */
export function useGithub(d: Dashboard, id: string, adapter?: PullsAdapter): GithubFeed {
  const live = computed(() => d.cfgOf(id, 'fd') === FD_GITHUB);
  const repo = computed(() => repoOf(d.cfgOf(id, 'repo')));
  const key = (): string => {
    const r = repo.value ?? '';
    const ok = live.value && d.ui.online && !!r;
    return keyOf(r, ok ? pullsUrl(r) : '', githubToken.version);
  };
  /** The last failure of this placement (cleared by a success). */
  const fail = ref<GithubError | null>(null);
  /** The token's version when the 回数の上限 was hit (a new token has its own limit). -1: not waiting. */
  let limitVer = -1;
  /**
   * 回数の上限のあいだ（戻る時刻まで）は、表示し直し・次の間隔・つながったときにも GitHub へ送らない（上限のあいだに送った分も
   * 数えられることがある、review 2026-12-16 #46）。トークンを入れ直せば取りに行く.
   */
  const waiting = (): GithubError | null => {
    const f = fail.value;
    return f?.kind === 'limit' && f.resetAt !== null && d.now() < f.resetAt && limitVer === githubToken.version ? f : null;
  };
  const opts = {
    adapter: {
      fetch: (k: string, signal: AbortSignal): Promise<Pr[]> => {
        const w = waiting();
        if (w) return Promise.reject(w);
        const ver = githubToken.version;
        return (adapter ?? currentPullsAdapter()).fetch(urlOfKey(k), signal).then((rows) => {
          fail.value = null;
          limitVer = -1;
          return rows;
        }, (e: unknown) => {
          if (!signal.aborted) {
            fail.value = e instanceof GithubError ? e : new GithubError('other');
            limitVer = fail.value.kind === 'limit' ? ver : -1;
          }
          throw e;
        });
      },
    },
  };
  const place = pullsSource.use(d, id, key, opts);
  const rows = computed<readonly Pr[] | null>(() => {
    if (!live.value) return null;
    // リポジトリを変えた直後は、前のリポジトリの PR を出さない（届くまで読み込み中）.
    return repoOfKey(place.key) === (repo.value ?? '') ? place.val : null;
  });
  const why = computed<GithubWhy>(() => {
    if (!live.value) return '';
    if (!repo.value) return 'repo';
    if (!d.ui.online) return rows.value ? '' : 'offline';
    if (place.st !== 'err') return '';
    const k = fail.value?.kind;
    return k === 'auth' || k === 'notfound' || k === 'limit' ? k : '';
  });
  const state = computed<WxState>(() => {
    if (!repo.value) return 'err';
    if (!d.ui.online) return rows.value ? 'ok' : 'err';
    const st = place.st;
    if (!rows.value && (st === 'ok' || st === 'stale')) return 'load';
    return st;
  });
  return {
    live, place, rows, state, why,
    last: computed(() => (rows.value ? place.at : null)),
    resetAt: computed(() => fail.value?.resetAt ?? null),
    retry: () => { limitVer = -1; pullsSource.retry(d, id, key(), opts); },
  };
}
