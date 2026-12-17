import { describe, expect, it } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore, widgetKey } from '../../app/store/persist';
import { WIDGET_DATA } from '../index';
import { rssData } from './data';
import { feedIndex, feedsEmpty, rssView, sampleFeeds } from './rss';
import { RSS_REFRESH_MS, rssFeedOf, rssSource, setRssFeed } from './status';

describe('rssView（プロトタイプ `feeds`・`feedItems`）', () => {
  const feeds = sampleFeeds();
  it('見本: Dev・Design・Tools、最初は Dev の4行と経過', () => {
    const v = rssView(feeds, 0);
    expect(v.feeds).toEqual([{ name: 'Dev', on: true, cls: 'on' }, { name: 'Design', on: false, cls: '' }, { name: 'Tools', on: false, cls: '' }]);
    expect(v.items).toEqual([
      { t: 'View Transitions 実践メモ', m: '2h' }, { t: 'CSS anchor positioning 入門', m: '5h' },
      { t: 'Node.js キュー設計の基本', m: '昨日' }, { t: 'SQLite をエッジで使う', m: '2日前' },
    ]);
  });
  it('切替で選んだフィードの行', () => {
    expect(rssView(feeds, 1).items[0]?.t).toBe('ガラス表現と可読性');
    expect(rssView(feeds, 1).feeds[1]?.on).toBe(true);
  });
  it('範囲外・不正な選択は最初のフィード。フィードが無ければ行も無い', () => {
    expect(feedIndex(feeds, 7)).toBe(0);
    expect(feedIndex(feeds, -1)).toBe(0);
    expect(feedIndex(feeds, 1.5)).toBe(0);
    expect(rssView([], 0)).toEqual({ feeds: [], items: [] });
    expect(feedsEmpty([])).toBe(true);
    expect(feedsEmpty([{ name: 'x', items: [] }])).toBe(true);
    expect(feedsEmpty(feeds)).toBe(false);
  });
});

describe('選んでいるフィードは記録に名前で保存する（利用者の決定 2026-12-04 U4）', () => {
  it('配置ごとに保存し、再読み込みのあとも同じフィード。別の配置と混ざらない', async () => {
    const store = memoryStore();
    const d = new Dashboard({ store, dataDefs: WIDGET_DATA, now: () => 0, setTimeout: () => 0 });
    const scope = effectScope();
    scope.run(() => d.start());
    setRssFeed(d, 'rss', 2);
    expect(rssFeedOf(d, 'rss')).toBe(2);
    expect(rssFeedOf(d, 'rss#2')).toBe(0);
    await nextTick();
    expect(String(store.get(widgetKey('rss')))).toContain('"feed":"Tools"');
    const d2 = new Dashboard({ store, dataDefs: WIDGET_DATA, now: () => 0, setTimeout: () => 0 });
    expect(rssFeedOf(d2, 'rss')).toBe(2);
    expect(d.exportJson()).toContain('"feed":"Tools"');
    scope.stop();
  });
  it('無くなったフィードの名前や壊れた記録は最初のフィード', () => {
    const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, now: () => 0, setTimeout: () => 0 });
    d.setData('rss', { feed: 'もう無い' });
    expect(rssFeedOf(d, 'rss')).toBe(0);
    expect(rssData.sanitize({ feed: 3 }, 0)).toEqual({ feed: '' });
    expect(rssData.sanitize({ feed: 'x'.repeat(500) }, 0)?.feed.length).toBe(80);
  });
  it('中継から取るときの更新の間隔は登録の refresh から（30分、P4d）。見本は取り直さない', () => {
    expect(RSS_REFRESH_MS).toBe(30 * 60_000);
    expect(rssSource.place(new Dashboard({ store: memoryStore(), dataDefs: {} }), 'rss', 'feeds').val).toEqual(sampleFeeds());
  });
});
