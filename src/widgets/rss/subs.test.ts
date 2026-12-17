/**
 * 購読するフィードと中継の URL（P4d）: 行の追加・変更・削除と上限、記録の検査、取りに行くフィードの名前、中継に頼む URL.
 */
import { describe, expect, it } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { WIDGET_DATA } from '../index';
import { rssData, SUBS_MAX, type RssData } from './data';
import { setRssFeed } from './status';
import { addSub, feedUrlOk, hostOf, liveSubs, patchSub, relayFeedUrl, relayUrlOk, removeSub, subsOf } from './subs';

const make = (): Dashboard => new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, now: () => 1000, setTimeout: () => 0 });

describe('中継の URL・フィードの URL', () => {
  it('中継: https、http は localhost だけ、利用者名は使えない', () => {
    expect(relayUrlOk('https://lgd-relay.me.workers.dev')).toBe(true);
    expect(relayUrlOk(' https://r.example/base/ ')).toBe(true);
    expect(relayUrlOk('http://localhost:8787')).toBe(true);
    expect(relayUrlOk('http://r.example')).toBe(false);
    expect(relayUrlOk('https://u:p@r.example')).toBe(false);
    expect(relayUrlOk('')).toBe(false);
    expect(relayUrlOk(3)).toBe(false);
    expect(relayUrlOk('https://r.example/' + 'x'.repeat(500))).toBe(false);
  });
  it('フィード: http・https、利用者名・パスワード無し、500 文字まで', () => {
    expect(feedUrlOk('https://blog.example.com/feed.xml')).toBe(true);
    expect(feedUrlOk('http://old.example/rss')).toBe(true);
    expect(feedUrlOk('ftp://x.example/a')).toBe(false);
    expect(feedUrlOk('https://u@x.example/a')).toBe(false);
    expect(feedUrlOk('feed.xml')).toBe(false);
    expect(feedUrlOk('  ')).toBe(false);
    expect(feedUrlOk('https://x.example/' + 'a'.repeat(500))).toBe(false);
  });
  it('relayFeedUrl: 中継の道の後ろに /feed、フィードの URL は url= に（中継の ? や # は捨てる）', () => {
    expect(relayFeedUrl('https://r.example', 'https://b.example/f?x=1&y=2')).toBe('https://r.example/feed?url=https%3A%2F%2Fb.example%2Ff%3Fx%3D1%26y%3D2');
    expect(relayFeedUrl('https://r.example/base//?q=1#h', ' https://b.example/ ')).toBe('https://r.example/base/feed?url=https%3A%2F%2Fb.example%2F');
    expect(hostOf('https://r.example:8443/x')).toBe('r.example:8443');
    expect(hostOf('nope')).toBe('');
  });
});

describe('liveSubs（取りに行くフィード）', () => {
  it('URL の使えない行は外す。名前が空ならホスト名（www. を外す）、同じ名前には 2・3 を付ける', () => {
    expect(liveSubs([
      { id: 1, name: '', url: 'https://www.example.com/feed' },
      { id: 2, name: ' 技術  ブログ ', url: ' https://a.example/rss ' },
      { id: 3, name: '技術 ブログ', url: 'https://b.example/rss' },
      { id: 4, name: 'x', url: 'javascript:alert(1)' },
      { id: 5, name: '', url: '' },
      { id: 6, name: '技術 ブログ', url: 'https://c.example/rss' },
    ])).toEqual([
      { name: 'example.com', url: 'https://www.example.com/feed' },
      { name: '技術 ブログ', url: 'https://a.example/rss' },
      { name: '技術 ブログ 2', url: 'https://b.example/rss' },
      { name: '技術 ブログ 3', url: 'https://c.example/rss' },
    ]);
  });
});

describe('行の追加・変更・削除', () => {
  it(`足すと空の行（id は時刻と既存の次の大きい方）。${String(SUBS_MAX)} 行までで、それ以上は null`, () => {
    const d = make();
    expect(addSub(d, 'rss')).toBe(1000);
    expect(addSub(d, 'rss')).toBe(1001);
    expect(subsOf(d, 'rss')).toEqual([{ id: 1000, name: '', url: '' }, { id: 1001, name: '', url: '' }]);
    for (let i = 2; i < SUBS_MAX; i++) addSub(d, 'rss');
    expect(subsOf(d, 'rss')).toHaveLength(SUBS_MAX);
    expect(addSub(d, 'rss')).toBeNull();
    expect(subsOf(d, 'rss')).toHaveLength(SUBS_MAX);
  });
  it('変えるのは指した行だけ（長さは切る）。消すと残りの並びはそのまま。選んでいるフィードは残す', () => {
    const d = make();
    d.setData<RssData>('rss', { feed: 'B', subs: [] });
    const a = addSub(d, 'rss') ?? -1;
    const b = addSub(d, 'rss') ?? -1;
    patchSub(d, 'rss', a, { url: 'https://a.example/rss' });
    patchSub(d, 'rss', b, { name: 'あ'.repeat(30) });
    expect(subsOf(d, 'rss')).toEqual([{ id: a, name: '', url: 'https://a.example/rss' }, { id: b, name: 'あ'.repeat(20), url: '' }]);
    removeSub(d, 'rss', a);
    expect(subsOf(d, 'rss')).toEqual([{ id: b, name: 'あ'.repeat(20), url: '' }]);
    expect(d.dataOf<RssData>('rss').feed).toBe('B');
  });
  it('置いた1個ごとに別の行（別の配置と混ざらない）', () => {
    const d = make();
    addSub(d, 'rss');
    expect(subsOf(d, 'rss#2')).toEqual([]);
  });
  it('チップでフィードを選んでも購読するフィードは残る', () => {
    const d = make();
    const a = addSub(d, 'rss') ?? -1;
    patchSub(d, 'rss', a, { url: 'https://a.example/rss' });
    setRssFeed(d, 'rss', 1);
    expect(d.dataOf<RssData>('rss')).toEqual({ feed: 'Design', subs: [{ id: a, name: '', url: 'https://a.example/rss' }] });
  });
});

describe('記録の検査（読み込み・壊れた記録）', () => {
  it('subs が無い記録は今までどおり', () => {
    expect(rssData.sanitize({ feed: 'Dev' }, 0)).toEqual({ feed: 'Dev' });
  });
  it(`配列でなければ空、壊れた行・同じ id は捨てる、${String(SUBS_MAX)} 行まで、長さは切る`, () => {
    expect(rssData.sanitize({ feed: '', subs: 'x' }, 0)).toEqual({ feed: '', subs: [] });
    expect(rssData.sanitize({
      feed: '',
      subs: [
        { id: 1, name: 'a', url: 'https://a.example' }, { id: 1, name: 'dup', url: '' }, null, { id: 'x', name: '', url: '' },
        { id: Infinity, name: '', url: '' }, { id: 2, name: 3, url: 'u'.repeat(600) }, { id: 3, name: 'n'.repeat(40), url: 4 },
      ],
    }, 0)).toEqual({
      feed: '',
      subs: [{ id: 1, name: 'a', url: 'https://a.example' }, { id: 2, name: '', url: 'u'.repeat(500) }, { id: 3, name: 'n'.repeat(20), url: '' }],
    });
    const many = Array.from({ length: 30 }, (_, i) => ({ id: i, name: '', url: '' }));
    expect(rssData.sanitize({ feed: '', subs: many }, 0)?.subs).toHaveLength(SUBS_MAX);
  });
});
