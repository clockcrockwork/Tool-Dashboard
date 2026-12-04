import { describe, expect, it } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { runtimeOf } from '../../app/runtime/runtime';
import { toPct, useFeed, type Feed, type Gauge, type Reading } from './feed';
import { meterText } from './meter';
import { batteryFeed, memoryFeed, storageFeed } from '../meter/device';
import { SETTINGS_STORE_CHARS, settingsStoreFeed } from '../meter/settings-store';

function make(): Dashboard {
  const d = new Dashboard({ store: memoryStore(), dataDefs: {}, now: () => 1_000_000, setTimeout: () => 0 });
  d.ui.tour = -1;
  d.g.groups = [{ id: 'g0', n: 'ボード 1' }, { id: 'g1', n: 'ボード 2' }];
  d.g.off = { ...d.g.off, weather: false, rain: false };
  d.g.place = { ...d.g.place, weather: 'g0', rain: 'g1' };
  return d;
}

/** A feed that counts reads and lets the test push changes. */
function fake(): { feed: Feed<Gauge>; reads: number; subs: number; push: (r: Reading<Gauge>) => void; next: number } {
  const s = { reads: 0, subs: 0, next: 50, push: (() => {}) as (r: Reading<Gauge>) => void };
  const feed: Feed<Gauge> = {
    id: 'test.fake', origin: 'manual',
    read: () => { s.reads++; return Promise.resolve({ state: 'ok', value: { pct: s.next } }); },
    watch: (cb) => { s.subs++; s.push = cb; return () => { s.subs--; s.push = () => {}; }; },
  };
  return Object.assign(s, { feed });
}
const flush = async (): Promise<void> => { await Promise.resolve(); await nextTick(); };

describe('useFeed (表示中だけ読む・購読する)', () => {
  it('reads once when shown and follows changes; a placement on another screen reads nothing', async () => {
    const d = make();
    const shown = fake();
    const hidden = fake();
    const scope = effectScope();
    const [a, b] = scope.run(() => [useFeed(d, 'weather', shown.feed), useFeed(d, 'rain', hidden.feed)]) ?? [];
    expect(a?.value.state).toBe('load');
    await flush();
    expect(a?.value).toEqual({ state: 'ok', value: { pct: 50 } });
    expect([shown.reads, shown.subs]).toEqual([1, 1]);
    expect([hidden.reads, hidden.subs, b?.value.state]).toEqual([0, 0, 'load']);
    shown.push({ state: 'ok', value: { pct: 70 } });
    expect(a?.value.value?.pct).toBe(70);
    scope.stop();
    expect(shown.subs).toBe(0);
  });

  it('reads nothing while the tab is behind, reads when it is back, and drops a result that arrives after hiding', async () => {
    const d = make();
    const f = fake();
    runtimeOf(d).page.shown = false;
    const scope = effectScope();
    const r = scope.run(() => useFeed(d, 'weather', f.feed));
    await flush();
    expect([f.reads, f.subs, r?.value.state]).toEqual([0, 0, 'load']);
    runtimeOf(d).page.shown = true;
    await flush();
    expect([f.reads, f.subs, r?.value.value?.pct]).toEqual([1, 1, 50]);
    scope.stop();

    let late: (v: Reading<Gauge>) => void = () => {};
    const slow: Feed<Gauge> = { id: 'x', origin: 'manual', read: () => new Promise((res) => { late = res; }) };
    const s2 = effectScope();
    const r2 = s2.run(() => useFeed(d, 'weather', slow));
    s2.stop();
    late({ state: 'ok', value: { pct: 9 } });
    await flush();
    expect(r2?.value.state).toBe('load');
  });

  it('in the same session, a first read that finishes after a watched value does not put the older value back (レビュー 2026-12-04 #31)', async () => {
    const d = make();
    let late: (v: Reading<Gauge>) => void = () => {};
    let fail: () => void = () => {};
    let push: (r: Reading<Gauge>) => void = () => {};
    const slow: Feed<Gauge> = {
      id: 'x', origin: 'manual',
      read: () => new Promise((res, rej) => { late = res; fail = () => { rej(new Error('late')); }; }),
      watch: (cb) => { push = cb; return () => { push = () => {}; }; },
    };
    const scope = effectScope();
    const r = scope.run(() => useFeed(d, 'weather', slow));
    await flush();
    push({ state: 'ok', value: { pct: 70 } });
    expect(r?.value.value?.pct).toBe(70);
    late({ state: 'ok', value: { pct: 40 } });
    await flush();
    expect(r?.value.value?.pct).toBe(70);
    scope.stop();
    // A late failure does not replace a watched value either.
    const s2 = effectScope();
    const r2 = s2.run(() => useFeed(d, 'weather', slow));
    await flush();
    push({ state: 'ok', value: { pct: 55 } });
    fail();
    await flush();
    expect(r2?.value).toEqual({ state: 'ok', value: { pct: 55 } });
    s2.stop();
  });

  it('a rejected read is 失敗 (err), not a value', async () => {
    const d = make();
    const scope = effectScope();
    const r = scope.run(() => useFeed(d, 'weather', { id: 'x', origin: 'manual', read: () => Promise.reject(new Error('x')) }));
    await flush();
    expect(r?.value.state).toBe('err');
    scope.stop();
  });
});

describe('toPct・meterText', () => {
  it('clamps to 0–100 and refuses a bad whole', () => {
    expect(toPct(1, 2)).toBe(50);
    expect(toPct(3, 2)).toBe(100);
    expect(toPct(1, 0)).toBeNull();
    expect(toPct(NaN, 1)).toBeNull();
  });
  it('shows a number only for a value; no sample number otherwise', () => {
    expect(meterText({ state: 'ok', value: { pct: 61.6 } }).num).toBe('62');
    expect(meterText({ state: 'load' }).num).toBe('…');
    expect(meterText({ state: 'none' })).toEqual({ num: '—', title: 'この環境では読めません' });
    expect(meterText({ state: 'err', note: 'x' }).title).toBe('読み取れませんでした（x）');
  });
});

describe('meter device feeds (ブラウザが読ませる範囲だけ)', () => {
  it('battery: level and charging; none without the API', async () => {
    const t = Object.assign(new EventTarget(), { level: 0.82, charging: false });
    const feed = batteryFeed({ getBattery: () => Promise.resolve(t) });
    expect(await feed.read()).toEqual({ state: 'ok', value: { pct: 82 }, note: '電池で動作中' });
    const seen: Reading<Gauge>[] = [];
    const off = feed.watch?.((r) => { seen.push(r); });
    await flush();
    t.level = 0.5; t.charging = true;
    t.dispatchEvent(new Event('levelchange'));
    expect(seen).toEqual([{ state: 'ok', value: { pct: 50 }, note: '充電中' }]);
    off?.();
    t.dispatchEvent(new Event('levelchange'));
    expect(seen).toHaveLength(1);
    expect(await batteryFeed({}).read()).toEqual({ state: 'none' });
    expect(await batteryFeed({ getBattery: () => Promise.reject(new Error('x')) }).read()).toEqual({ state: 'err' });
  });

  it('storage: this site\'s usage of its quota (not the device); none without the API', async () => {
    const feed = storageFeed({ storage: { estimate: () => Promise.resolve({ usage: 61, quota: 100 }) } });
    expect(await feed.read()).toEqual({ state: 'ok', value: { pct: 61 }, note: '大きな記録（スケッチ・会話など）の保存先のうち使用中' });
    expect(await storageFeed({}).read()).toEqual({ state: 'none' });
    expect((await storageFeed({ storage: { estimate: () => Promise.resolve({}) } }).read()).state).toBe('err');
  });

  it('設定の保存先 (U7): the characters in the settings store (every key) of about 5 million', async () => {
    const store = memoryStore({ 'lgd.v1:global': 'x'.repeat(1_000_000 - 'lgd.v1:global'.length), 'other.app': 'y'.repeat(250_000 - 'other.app'.length) });
    const d = new Dashboard({ store, dataDefs: {}, now: () => 0, setTimeout: () => 0 });
    expect(d.savedChars()).toBe(1_250_000);
    expect(await settingsStoreFeed(d).read()).toEqual({ state: 'ok', value: { pct: 25 }, note: '設定と記録の保存先（約5MB）のうち使用中' });
    const broken = new Dashboard({ store: { ...memoryStore(), keys: () => { throw new Error('denied'); } }, dataDefs: {}, now: () => 0, setTimeout: () => 0 });
    expect(await settingsStoreFeed(broken).read()).toEqual({ state: 'err' });
    expect(SETTINGS_STORE_CHARS).toBe(5_000_000);
  });
  it('memory: this page\'s JS heap of its limit; none (with the reason) without the API', async () => {
    expect(await memoryFeed({ memory: { usedJSHeapSize: 47, jsHeapSizeLimit: 100 } }).read()).toEqual({ state: 'ok', value: { pct: 47 }, note: 'このページが使える量のうち使用中' });
    expect(await memoryFeed({}).read()).toEqual({ state: 'none', note: '端末のメモリ使用率はブラウザから読めません' });
  });
});
