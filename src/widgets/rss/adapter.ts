/**
 * RSS の取得の境界. 見本: 一定時間後に `sample.ts` の見本が「届いた」ことにするだけ（接続の点で見本と示す。実際に取得できたとは
 * 扱わない）。P4d: 同梱の中継（`relay/`、Cloudflare Workers）からフィードを取る（`fetch` はここだけ、ESLint の G3）。
 * 購読しているフィードを1つずつ中継に頼み、まとめて返す（1つが取れなくてもほかは出す）.
 */
import { sampleAdapter, type SourceAdapter } from '../shared/source';
import { sampleFeeds, type Feed } from './rss';
import { relayFeedUrl, type LiveSub } from './subs';
import { decodeFeed, parseFeedXml, XML_MAX, type LiveItem } from './xml';

export type RssAdapter = SourceAdapter<Feed[]>;

export function sampleRss(ms = 1100): RssAdapter {
  return sampleAdapter(() => sampleFeeds(), ms);
}

/** 中継が付ける印（`relay/src/relay.ts` の `RELAY_MARK`）. 無い応答は中継からのものではない（URL の誤り）. */
export const RELAY_HEADER = 'x-lgd-relay';

/** 中継そのものの失敗（全部のフィードに当たる）: このページを許していない・中継につながらない（URL の誤り・止まっている）. */
export type RelayFailKind = 'origin' | 'relay';
export class RelayError extends Error {
  constructor(readonly kind: RelayFailKind) {
    super('rss relay ' + kind);
  }
}
/** 1つのフィードの失敗: フィードの URL を中継が断った・フィードでない・大きすぎる・取れなかった. */
export type FeedFail = 'url' | 'notfeed' | 'large' | 'upstream';

export type LiveFeed = Readonly<{ name: string; url: string; items: readonly LiveItem[]; fail: FeedFail | null }>;

export type FeedsAdapter = Readonly<{ fetch: (relay: string, subs: readonly LiveSub[], signal: AbortSignal) => Promise<LiveFeed[]> }>;

/** 中継の答え（印のある応答の状態）→ フィードの失敗. */
export function feedFailOf(status: number): FeedFail {
  if (status === 400) return 'url';
  if (status === 413) return 'large';
  if (status === 415) return 'notfeed';
  return 'upstream';
}

async function one(relay: string, sub: LiveSub, signal: AbortSignal): Promise<LiveFeed> {
  let res: Response;
  try {
    res = await fetch(relayFeedUrl(relay, sub.url), { signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
  } catch (e) {
    if (signal.aborted) throw e;
    // 中継につながらない（止まっている・URL の誤り・CORS で読めない）.
    throw new RelayError('relay');
  }
  const mark = res.headers.get(RELAY_HEADER);
  if (!mark) throw new RelayError('relay');
  if (res.status === 403 && mark === 'origin') throw new RelayError('origin');
  // 中継の道が違う（中継の URL の誤り）.
  if (mark === 'path') throw new RelayError('relay');
  const fail = (f: FeedFail): LiveFeed => ({ name: sub.name, url: sub.url, items: [], fail: f });
  if (!res.ok) return fail(feedFailOf(res.status));
  const bytes = await res.arrayBuffer().catch(() => null);
  if (!bytes) return fail('upstream');
  if (bytes.byteLength > XML_MAX) return fail('large');
  const items = parseFeedXml(decodeFeed(bytes, res.headers.get('content-type')), sub.url);
  return items ? { name: sub.name, url: sub.url, items, fail: null } : fail('notfeed');
}

export const RELAY_FEEDS: FeedsAdapter = {
  fetch: async (relay, subs, signal) => {
    const got = await Promise.allSettled(subs.map(s => one(relay, s, signal)));
    // 中継そのものの失敗は全体の失敗（このページを許していない、を先に言う）.
    const errs = got.flatMap(g => (g.status === 'rejected' ? [g.reason as unknown] : []));
    if (errs.length) {
      if (signal.aborted) throw errs[0];
      const relayErrs = errs.filter((e): e is RelayError => e instanceof RelayError);
      throw relayErrs.find(e => e.kind === 'origin') ?? relayErrs[0] ?? new RelayError('relay');
    }
    return got.flatMap(g => (g.status === 'fulfilled' ? [g.value] : []));
  },
};

let feeds: FeedsAdapter = RELAY_FEEDS;
export function currentFeedsAdapter(): FeedsAdapter {
  return feeds;
}
/** Tests and stories: replace the network side. */
export function setFeedsAdapter(a: FeedsAdapter | null): void {
  feeds = a ?? RELAY_FEEDS;
}
