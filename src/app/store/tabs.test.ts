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

/**
 * Two tabs over one storage: a write of one tab reaches the other as a storage event. With `late`, the events wait in
 * a queue until `deliver()` (the browser hands them over later, as a task).
 */
function twoTabs(late = false) {
  const shared = memoryStore();
  const queue: (() => void)[] = [];
  const deliver = (): void => { for (const f of queue.splice(0)) f(); };
  const tab = (): { d: Dashboard; writes: string[]; stop: () => void } => {
    const writes: string[] = [];
    let self: ((k: string, v: string | null) => void) | null = null;
    const store: SectionStore = {
      get: k => shared.get(k), keys: () => shared.keys(), remove: (k) => { shared.remove(k); },
      set: (k, v) => {
        writes.push(k);
        shared.set(k, v);
        for (const o of tabs) if (o.store !== store) { const send = (): void => { o.notify?.(k, v); }; if (late) queue.push(send); else send(); }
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
  return { shared, tab, deliver };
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

  it('a change from another tab is not undone by this tab\'s undo; this tab\'s own change still is (review 2026-12-04 #33)', async () => {
    const { tab } = twoTabs();
    const a = tab(), b = tab();
    await nextTick();
    b.d.g.gs.dens = 2;
    await nextTick();
    expect(b.d.canUndo).toBe(true);
    a.d.g.gs.theme = 'dark';
    await nextTick();
    expect([b.d.g.gs.theme, b.d.g.gs.dens]).toEqual(['dark', 2]);
    expect(b.d.canUndo).toBe(true);
    b.d.undo();
    await nextTick();
    expect([b.d.g.gs.theme, b.d.g.gs.dens]).toEqual(['dark', 1]);
    expect([a.d.g.gs.theme, a.d.g.gs.dens]).toEqual(['dark', 1]);
    a.stop(); b.stop();
  });

  it('外す → 別のタブで時計の設定 → 元に戻す: メモが戻り、時計の設定は残る（review 2026-12-04 #33）', async () => {
    const { tab } = twoTabs();
    const a = tab(), b = tab();
    await nextTick();
    a.d.unplace('memo');
    await nextTick();
    b.d.setCfg('clock', 'sec', false);
    await nextTick();
    expect(a.d.cfgOf('clock', 'sec')).toBe(false);
    a.d.undo();
    await nextTick();
    expect(a.d.g.off.memo).toBeUndefined();
    expect(a.d.cfgOf('clock', 'sec')).toBe(false);
    expect(b.d.g.off.memo).toBeUndefined();
    expect(b.d.cfgOf('clock', 'sec')).toBe(false);
    a.stop(); b.stop();
  });

  it('when the other tab changed the same thing, undo says why it cannot undo', async () => {
    const { tab } = twoTabs();
    const a = tab(), b = tab();
    await nextTick();
    a.d.g.gs.dens = 2;
    await nextTick();
    b.d.g.gs.dens = 0;
    await nextTick();
    expect(a.d.canUndo).toBe(false);
    a.d.undo();
    expect(a.d.ui.toasts.at(-1)?.text).toBe('別のタブで同じところが変わったため、戻せません');
    expect(a.d.g.gs.dens).toBe(0);
    a.stop(); b.stop();
  });

  it('late events: the same memo typed in A then B — both end on B\'s text, an older event never puts A\'s back (review 2026-12-04 #33)', async () => {
    const { shared, tab, deliver } = twoTabs(true);
    const a = tab(), b = tab();
    await nextTick();
    a.d.setData<Memo>('memo', { text: 'A の入力' });
    await nextTick();
    b.d.setData<Memo>('memo', { text: 'B の入力' });
    await nextTick();
    deliver();
    await nextTick();
    const saved = (JSON.parse(shared.get(widgetKey('memo')) ?? '{}') as { data: Memo }).data.text;
    expect(saved).toBe('B の入力');
    expect(a.d.dataOf<Memo>('memo').text).toBe('B の入力');
    expect(b.d.dataOf<Memo>('memo').text).toBe('B の入力');
    deliver();
    await nextTick();
    expect(shared.get(widgetKey('memo'))).toContain('B の入力');
    a.stop(); b.stop();
  });

  it('global section: a layout change in A and a theme change in B close together both survive (merged before writing)', async () => {
    const { shared, tab, deliver } = twoTabs(true);
    const a = tab(), b = tab();
    await nextTick();
    a.d.unplace('memo');
    await nextTick();
    b.d.g.gs.theme = 'dark';
    await nextTick();
    // B wrote before A's event arrived: B took in A's change instead of writing over it.
    const g = JSON.parse(shared.get(GLOBAL_KEY) ?? '{}') as { off: Record<string, boolean>; gs: { theme: string } };
    expect(g.off.memo).toBe(true);
    expect(g.gs.theme).toBe('dark');
    expect(b.d.g.off.memo).toBe(true);
    deliver();
    await nextTick();
    expect([a.d.g.off.memo, a.d.g.gs.theme]).toEqual([true, 'dark']);
    // B's undo puts back B's theme only, not A's removal.
    b.d.undo();
    await nextTick();
    expect([b.d.g.off.memo, b.d.g.gs.theme]).toEqual([true, null]);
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

  it('the save problem band follows what other tabs write: a section another tab made unreadable shows it, a readable write clears it (利用者の決定 2026-12-09)', async () => {
    const shared = memoryStore();
    let t = 1_000_000;
    const d = new Dashboard({ store: shared, dataDefs: DEFS, now: () => (t += 1000), setTimeout: () => 0 });
    const stop = d.start();
    await nextTick();
    expect(d.ui.saveLocked).toBe(0);
    shared.remote(widgetKey('memo'), JSON.stringify({ v: 99, cfg: {}, data: { text: 'newer' } }));
    expect(d.ui.saveLocked).toBe(1);
    shared.remote(widgetKey('memo'), JSON.stringify({ v: 1, dv: 1, cfg: {}, data: { text: 'readable again' } }));
    expect(d.lockedKeys()).toEqual([]);
    expect(d.ui.saveLocked).toBe(0);
    stop();
  });

  it('global section: A removes the memo and B removes the TODO close together — both stay removed (per placement, review 2026-12-05 #33)', async () => {
    const { shared, tab, deliver } = twoTabs(true);
    const a = tab(), b = tab();
    await nextTick();
    a.d.unplace('memo');
    await nextTick();
    b.d.unplace('todo');
    await nextTick();
    deliver();
    await nextTick();
    const g = JSON.parse(shared.get(GLOBAL_KEY) ?? '{}') as { off: Record<string, boolean> };
    expect([g.off.memo, g.off.todo]).toEqual([true, true]);
    expect([a.d.g.off.memo, a.d.g.off.todo]).toEqual([true, true]);
    expect([b.d.g.off.memo, b.d.g.off.todo]).toEqual([true, true]);
    // Each tab's undo puts back its own removal only.
    a.d.undo();
    await nextTick();
    deliver();
    await nextTick();
    expect([a.d.g.off.memo, a.d.g.off.todo]).toEqual([undefined, true]);
    expect([b.d.g.off.memo, b.d.g.off.todo]).toEqual([undefined, true]);
    a.stop(); b.stop();
  });

  it('global section: a placement added in each tab close together — both are in the order with their records', async () => {
    const { shared, tab, deliver } = twoTabs(true);
    const a = tab(), b = tab();
    await nextTick();
    const ia = a.d.addInstance('memo') ?? '';
    a.d.setData<Memo>(ia, { text: 'A の2つ目' });
    await nextTick();
    const ib = b.d.addInstance('memo') ?? '';
    await nextTick();
    deliver();
    await nextTick(); await nextTick();
    const order = (JSON.parse(shared.get(GLOBAL_KEY) ?? '{}') as { order: string[] }).order;
    expect(ia).not.toBe('');
    expect(order).toContain(ia);
    expect(order).toContain(ib);
    expect(b.d.dataOf<Memo>(ia).text).toBe('A の2つ目');
    a.stop(); b.stop();
  });

  it('a saved global section that differs only in form (an older build, fewer keys) is not taken as another tab\'s change: undo still works', async () => {
    const shared = memoryStore({ [GLOBAL_KEY]: JSON.stringify({ v: 1, tourDone: true }) });
    let t = 1_000_000;
    const d = new Dashboard({ store: shared, dataDefs: DEFS, now: () => (t += 1000), setTimeout: () => 0 });
    const stop = d.start();
    await nextTick();
    d.unplace('todo');
    await nextTick();
    expect(d.canUndo).toBe(true);
    d.undo();
    await nextTick();
    expect(d.g.off.todo).toBeUndefined();
    expect(d.ui.toasts.at(-1)?.text).toBe('元に戻しました');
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
