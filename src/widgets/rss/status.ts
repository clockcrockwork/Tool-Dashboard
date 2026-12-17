/**
 * RSS の状態: 5つの状態と取った内容は一時状態（保存しない。表示中だけ取得・更新。`../shared/source.ts`）。選んでいるフィードは
 * 記録（`data.ts`、利用者の決定 2026-12-04 U4）に名前で保存する。
 * 開発用の表示テストからは `setRssState(d, 'err')` のように呼ぶ。見本（`rssSource`）と、中継から取るとき（`feed.ts` の
 * `feedsSource`、P4d）の両方に当てる.
 */
import { REGISTRY } from '../../app/registry/registry';
import type { Dashboard } from '../../app/store/store';
import { externalSource, type SourceState } from '../shared/source';
import { feedsEmpty, sampleFeeds, type Feed } from './rss';
import { sampleRss } from './adapter';
import type { RssData } from './data';
import { feedsSource } from './feed';

const every = REGISTRY.rss?.refresh?.every;
/** Freshness of the feeds fetched through the relay: the registry `refresh` (P4d). The sample is not fetched again. */
export const RSS_REFRESH_MS: number | null = typeof every === 'number' ? every * 1000 : null;
export const RSS_KEY = 'feeds';

/** 見本（既定）. キーが空のとき（中継から取っている間）は何もしない. */
export const rssSource = externalSource<Feed[]>({ initial: () => sampleFeeds(), adapter: () => sampleRss(), refreshMs: null, empty: feedsEmpty, skip: k => k === '' });

/** The feeds whose names the chips show: the fetched ones while 中継 is chosen, else the sample. */
function feedsOf(d: Dashboard, id: string): readonly { name: string }[] {
  if (d.cfgOf(id, 'fd') === '中継') return feedsSource.runtime(d).places[id]?.val ?? [];
  return rssSource.place(d, id, RSS_KEY).val;
}

/** The chosen feed of a placement, as its place in the feeds now (0 until one is chosen, or when it is gone). */
export function rssFeedOf(d: Dashboard, id: string): number {
  const name = d.dataOf<RssData | undefined>(id)?.feed ?? '';
  return Math.max(0, feedsOf(d, id).findIndex(f => f.name === name));
}
/** Chooses the `i`-th feed (saved by its name). */
export function setRssFeed(d: Dashboard, id: string, i: number): void {
  const f = feedsOf(d, id)[i];
  // 購読するフィード（`subs`）は残す.
  if (f) d.setData<RssData>(id, { ...(d.dataOf<RssData | undefined>(id) ?? {}), feed: f.name });
}

export const setRssState = (d: Dashboard, st: SourceState): void => { rssSource.setState(d, st); feedsSource.setState(d, st); };
export const rssState = (d: Dashboard): SourceState => rssSource.state(d);
export const retryRss = (d: Dashboard, id: string): void => { rssSource.retry(d, id, RSS_KEY, { adapter: sampleRss(1400) }); };
