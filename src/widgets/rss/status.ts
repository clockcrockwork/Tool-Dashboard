/**
 * RSS の状態: 5つの状態と取った内容は一時状態（保存しない。表示中だけ取得・更新。`../shared/source.ts`）。選んでいるフィードは
 * 記録（`data.ts`、利用者の決定 2026-12-04 U4）に名前で保存する。
 * 開発用の表示テストからは `setRssState(d, 'err')` のように呼ぶ。
 */
import { REGISTRY } from '../../app/registry/registry';
import type { Dashboard } from '../../app/store/store';
import { externalSource, type SourceState } from '../shared/source';
import { feedsEmpty, sampleFeeds, type Feed } from './rss';
import { sampleRss } from './adapter';
import type { RssData } from './data';

const every = REGISTRY.rss?.refresh?.every;
/** Freshness from the registry `refresh` (null until P4: the sample is not fetched again). */
export const RSS_REFRESH_MS: number | null = typeof every === 'number' ? every * 1000 : null;
export const RSS_KEY = 'feeds';

export const rssSource = externalSource<Feed[]>({ initial: () => sampleFeeds(), adapter: () => sampleRss(), refreshMs: RSS_REFRESH_MS, empty: feedsEmpty });

const feedsOf = (d: Dashboard, id: string): readonly Feed[] => rssSource.place(d, id, RSS_KEY).val;

/** The chosen feed of a placement, as its place in the feeds now (0 until one is chosen, or when it is gone). */
export function rssFeedOf(d: Dashboard, id: string): number {
  const name = d.dataOf<RssData | undefined>(id)?.feed ?? '';
  return Math.max(0, feedsOf(d, id).findIndex(f => f.name === name));
}
/** Chooses the `i`-th feed (saved by its name). */
export function setRssFeed(d: Dashboard, id: string, i: number): void {
  const f = feedsOf(d, id)[i];
  if (f) d.setData<RssData>(id, { feed: f.name });
}

export const setRssState = (d: Dashboard, st: SourceState): void => { rssSource.setState(d, st); };
export const rssState = (d: Dashboard): SourceState => rssSource.state(d);
export const retryRss = (d: Dashboard, id: string): void => { rssSource.retry(d, id, RSS_KEY, { adapter: sampleRss(1400) }); };
