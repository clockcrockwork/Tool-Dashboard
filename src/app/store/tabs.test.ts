/**
 * P3a タブ間の同期（実装ガイド 7.3）: 他のタブの書き込みを同じ検証で反映し、書き戻さない。2つの Dashboard が1つの
 * 保存先を共有し、片方の書き込みをもう片方へ `remote` で知らせる（ブラウザの storage イベントと同じ）。
 */
import { describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { Dashboard, type WidgetDataDef } from './store';
import { GLOBAL_KEY, memoryStore, widgetKey, type SectionStore } from './persist';

type Memo = { text: string };
const memoDef: WidgetDataDef<Memo> = {
  version: 1,
  initial: () => ({ text: '# メモ' }),
  sanitize: raw => (raw && typeof raw === 'object' && typeof (raw as Memo).text === 'string' ? { text: (raw as Memo).text } : null),
};
const DEFS = { memo: memoDef } as Readonly<Record<string, WidgetDataDef<unknown>>>;

/** Two tabs over one storage: a write of one tab reaches the other as a storage event. */
function twoTabs() {
  const shared = memoryStore();
  const tab = (): { d: Dashboard; writes: string[]; stop: () => void } => {
    const writes: string[] = [];
    let self: ((k: string, v: string | null) => void) | null = null;
    const store: SectionStore = {
      get: k => shared.get(k), keys: () => shared.keys(), remove: (k) => { shared.remove(k); },
      set: (k, v) => {
        writes.push(k);
        shared.set(k, v);
        for (const o of tabs) if (o.store !== store) o.notify?.(k, v);
      },
      watch: (fn) => { self = fn; return () => { self = null; }; },
    };
    const entry = { store, notify: (k: string, v: string | null) => { self?.(k, v); } };
    tabs.push(entry);
    let t = 1_000_000;
    const d = new Dashboard({ store, dataDefs: DEFS, now: () => (t += 1000), setTimeout: () => 0 });
    return { d, writes, stop: d.start() };
  };
  const tabs: { store: SectionStore; notify?: (k: string, v: string | null) => void }[] = [];
  return { shared, tab };
}

describe('タブ間の同期 (storage event)', () => {
  it('a widget change in one tab appears in the other, and the other tab does not write it back', async () => {
    const { tab } = twoTabs();
    const a = tab(), b = tab();
    await nextTick();
    a.writes.length = 0; b.writes.length = 0;
    a.d.setData<Memo>('memo', { text: 'A で書いた' });
    await nextTick();
    expect(a.writes).toEqual([widgetKey('memo')]);
    expect(b.d.dataOf<Memo>('memo').text).toBe('A で書いた');
    await nextTick();
    expect(b.writes).toEqual([]);
    a.stop(); b.stop();
  });

  it('a global change (theme, a new placement) appears in the other tab with the new placement\'s section', async () => {
    const { tab } = twoTabs();
    const a = tab(), b = tab();
    await nextTick();
    a.d.g.gs.theme = 'dark';
    await nextTick();
    expect(b.d.g.gs.theme).toBe('dark');
    const id = a.d.addInstance('memo');
    expect(id).not.toBeNull();
    a.d.setData<Memo>(id ?? '', { text: '2つ目' });
    await nextTick(); await nextTick();
    expect(b.d.g.order).toContain(id);
    expect(b.d.dataOf<Memo>(id ?? '').text).toBe('2つ目');
    b.writes.length = 0;
    await nextTick();
    expect(b.writes).toEqual([]);
    a.stop(); b.stop();
  });

  it('a change from another tab is not undone by this tab\'s undo (the history starts over)', async () => {
    const { tab } = twoTabs();
    const a = tab(), b = tab();
    await nextTick();
    b.d.g.gs.dens = 2;
    await nextTick();
    expect(b.d.canUndo).toBe(true);
    a.d.g.gs.theme = 'dark';
    await nextTick();
    expect(b.d.canUndo).toBe(false);
    expect([b.d.g.gs.theme, b.d.g.gs.dens]).toEqual(['dark', 2]);
    a.stop(); b.stop();
  });

  it('a section another tab wrote that this build cannot read is kept as is and never overwritten', async () => {
    const shared = memoryStore();
    let t = 1_000_000;
    const d = new Dashboard({ store: shared, dataDefs: DEFS, now: () => (t += 1000), setTimeout: () => 0 });
    const stop = d.start();
    await nextTick();
    const future = JSON.stringify({ v: 99, cfg: {}, data: { text: 'newer' } });
    shared.remote(widgetKey('memo'), future);
    d.setData<Memo>('memo', { text: 'こちらの変更' });
    await nextTick();
    expect(shared.get(widgetKey('memo'))).toBe(future);
    expect(d.lockedKeys()).toContain(widgetKey('memo'));
    // Broken JSON in the global section: same, nothing is applied or written.
    const before = JSON.stringify(d.g);
    shared.remote(GLOBAL_KEY, '{not json');
    await nextTick();
    expect(JSON.stringify(d.g)).toBe(before);
    expect(shared.get(GLOBAL_KEY)).toBe('{not json');
    stop();
  });

  it('keys of other apps and removals are ignored', async () => {
    const shared = memoryStore();
    const d = new Dashboard({ store: shared, dataDefs: DEFS, now: () => 1_000_000, setTimeout: () => 0 });
    const stop = d.start();
    await nextTick();
    const before = JSON.stringify(d.g);
    shared.remote('other-app', '{}');
    shared.remote(widgetKey('memo'), null);
    await nextTick();
    expect(JSON.stringify(d.g)).toBe(before);
    expect(d.dataOf<Memo>('memo').text).toBe('# メモ');
    stop();
  });
});
