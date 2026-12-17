/**
 * P3d: 大きな記録（IndexedDB）の書き出し・読み込みと、読み込む前の状態の写し（1世代、再読み込みのあとも残る）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { BACKUP_FAILED, Dashboard, DATA_LIMITS, IMPORT_LIMIT_REASON, IMPORT_REASONS, IMPORT_RECORDS_UNREAD } from './store';
import { memoryStore, widgetKey, type SectionStore } from './persist';
import { createRecords, memoryBackend, memoryBus, type RecordBackend } from './records';
import { WIDGET_DATA, WIDGET_RUNNERS } from '../../widgets';
import { startRuntime } from '../runtime/runtime';
import { WIDGET_RECORDS } from '../../widgets/records';
import { initialTable, tableRecord } from '../../widgets/table/table';
import type { MemoData } from '../../widgets/memo/data';
import { exportCopy, importText, restoreBeforeImport, RESTORE_PARTIAL } from './sheets';
import { chatKey } from '../../widgets/chat/status';

const T0 = Date.UTC(2026, 11, 9, 1, 0, 0);
function make(store: SectionStore = memoryStore(), be: RecordBackend = memoryBackend()) {
  let t = T0;
  const records = createRecords(be);
  const d = new Dashboard({ store, dataDefs: WIDGET_DATA, now: () => (t += 1000), setTimeout: () => 0, records, recordKinds: WIDGET_RECORDS });
  const stop = d.start();
  return { d, stop, records, store, be };
}
const table = (cell: string): unknown => tableRecord({ ...initialTable(), rows: [[cell, ''], ['', '']] });

/** A dashboard with two tables (`table`, `table#2`) and their records, plus things the export must leave out. */
async function withTables() {
  const m = make();
  const t2 = m.d.addInstance('table');
  expect(t2).toBe('table#2');
  m.d.setData<MemoData>('memo', { text: '# 元のメモ', done: {} });
  await m.records.set('table:table', table('元の表'));
  await m.records.set('table#2:table', table('2つ目'));
  await m.records.set('table:unknown', { x: 1 });
  await m.records.set('table#9:table', table('置いていない'));
  await nextTick();
  return m;
}

describe('書き出しに大きな記録を入れる (P3d)', () => {
  it('carries the records of placed widgets whose key the kind knows; nothing else', async () => {
    const { d } = await withTables();
    const o = JSON.parse((await d.exportAll()).text) as { records: Record<string, unknown> };
    expect(Object.keys(o.records).sort()).toEqual(['table#2:table', 'table:table']);
    expect(o.records['table:table']).toEqual(table('元の表'));
  });

  it('carries a record whose write failed (the band offers ファイルに保存 for it)', async () => {
    const mem = memoryBackend();
    let full = false;
    const { d, records } = make(memoryStore(), { ...mem, set: (k, v) => (full ? Promise.reject(new Error('full')) : mem.set(k, v)) });
    d.addInstance('table');
    full = true;
    await records.set('table:table', table('まだ書けていない')).catch(() => undefined);
    const o = JSON.parse((await d.exportAll()).text) as { records: Record<string, unknown> };
    expect(o.records['table:table']).toEqual(table('まだ書けていない'));
  });

  it('says when a record could not be read (the file has the rest)', async () => {
    const mem = memoryBackend({ 'table:table': table('a') });
    const { d } = make(memoryStore(), { ...mem, get: () => Promise.reject(new Error('io')) });
    d.addInstance('table');
    const r = await d.exportAll();
    expect(r.missed).toBe(true);
    expect((JSON.parse(r.text) as { widgets: object }).widgets).toBeTruthy();
  });
});

describe('書き出し（コピー）にも大きな記録 (P3d)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('hands the text over as a promise where the clipboard takes one (Safari: only within the click)', async () => {
    const { d } = await withTables();
    let item: { types: Record<string, Promise<Blob>> } | null = null;
    vi.stubGlobal('ClipboardItem', class { constructor(public types: Record<string, Promise<Blob>>) {} });
    vi.stubGlobal('navigator', { clipboard: { write: (items: { types: Record<string, Promise<Blob>> }[]) => { item = items[0] ?? null; return Promise.resolve(); }, writeText: () => Promise.reject(new Error('not used')) } });
    expect(await exportCopy(d)).toBe(true);
    const blob = await (item as { types: Record<string, Promise<Blob>> } | null)?.types['text/plain'];
    expect(await blob?.text()).toContain('元の表');
    expect(d.ui.toasts.at(-1)?.text).toBe('設定と記録をコピーしました');
  });
});

describe('読み込みで大きな記録も置き換える (P3d)', () => {
  async function exported() {
    const src = make();
    src.d.addInstance('table');
    src.d.setData<MemoData>('memo', { text: '# 読み込んだメモ', done: {} });
    await src.records.set('table:table', table('読み込んだ表'));
    return (await src.d.exportAll()).text;
  }

  it('writes the file\'s records, removes records of its placements that the file does not have, keeps the others', async () => {
    const { d, records } = await withTables();
    const seen: string[] = [];
    records.watch((k) => { seen.push(k); });
    const r = await d.importAll(await exported());
    expect(r.ok).toBe(true);
    expect(await records.get('table:table')).toEqual(table('読み込んだ表'));
    // table#2 is in the file (placed) but has no record there: it starts empty, like a new placement.
    expect(await records.get('table#2:table')).toBeUndefined();
    // Not part of the file's placements: kept.
    expect(await records.get('table#9:table')).toEqual(table('置いていない'));
    expect(seen.sort()).toEqual(['table#2:table', 'table:table']);
  });

  it('refuses the whole file when a record cannot be read (nothing changes)', async () => {
    const { d, records } = await withTables();
    const o = JSON.parse(await exported()) as { records: Record<string, unknown> };
    o.records['table:table'] = { v: 99 };
    const r = await d.importAll(JSON.stringify(o));
    expect(r).toEqual({ ok: false, reason: IMPORT_REASONS.broken });
    expect(await records.get('table:table')).toEqual(table('元の表'));
    expect((d.data.memo as MemoData).text).toBe('# 元のメモ');
  });

  it('a file without records (an older export) leaves the records as they are', async () => {
    const { d, records } = await withTables();
    const o = JSON.parse(await exported()) as Record<string, unknown>;
    delete o.records;
    const text = JSON.stringify(o);
    expect(d.previewImport(text)).toMatchObject({ ok: true, records: false });
    expect((await d.importAll(text)).ok).toBe(true);
    expect(await records.get('table:table')).toEqual(table('元の表'));
    expect((d.data.memo as MemoData).text).toBe('# 読み込んだメモ');
  });

  it('records of a kind the placement is not are skipped (table data under a memo ID)', async () => {
    const { d, records } = await withTables();
    const o = JSON.parse(await exported()) as { records: Record<string, unknown> };
    o.records['memo:table'] = table('x');
    expect((await d.importAll(JSON.stringify(o))).ok).toBe(true);
    expect(await records.get('memo:table')).toBeUndefined();
  });

  it('undo puts back the sections and the records', async () => {
    const { d, records } = await withTables();
    const r = await d.importAll(await exported());
    if (!r.ok) throw new Error(r.reason);
    await r.undo();
    expect((d.data.memo as MemoData).text).toBe('# 元のメモ');
    expect(await records.get('table:table')).toEqual(table('元の表'));
    expect(await records.get('table#2:table')).toEqual(table('2つ目'));
    expect(d.ui.backupAt).toBeNull();
  });

  it('large records may take the file over the size of the settings (約5MB), up to the file limit', async () => {
    const { d } = await withTables();
    const o = JSON.parse(await exported()) as { records: Record<string, unknown> };
    o.records['table:table'] = table('x'.repeat(DATA_LIMITS.chars));
    expect((await d.importAll(JSON.stringify(o))).ok).toBe(true);
    const big = JSON.parse(await exported()) as { global: { pad?: string } };
    big.global.pad = 'x'.repeat(DATA_LIMITS.chars);
    expect(d.previewImport(JSON.stringify(big))).toEqual({ ok: false, reason: IMPORT_LIMIT_REASON });
  });
});

describe('読み込む前の状態を1世代残す（再読み込みのあとも） (P3d)', () => {
  it('is kept in the record store and restored by a later page (sections and records)', async () => {
    const store = memoryStore(), be = memoryBackend();
    const a = make(store, be);
    a.d.addInstance('table');
    a.d.setData<MemoData>('memo', { text: '# 元のメモ', done: {} });
    await a.records.set('table:table', table('元の表'));
    await nextTick();
    const src = make();
    src.d.setData<MemoData>('memo', { text: '# 読み込んだメモ', done: {} });
    await src.records.set('table:table', table('読み込んだ表'));
    expect((await a.d.importAll((await src.d.exportAll()).text)).ok).toBe(true);
    a.d.saveAllNow();
    await a.records.settled();
    a.stop();

    // A new page load on the same storage.
    const b = make(store, be);
    await vi.waitFor(() => { expect(b.d.ui.backupAt).toBeTypeOf('number'); });
    expect((b.d.data.memo as MemoData).text).toBe('# 読み込んだメモ');
    expect(await b.d.restoreBackup()).toBe('done');
    expect((b.d.data.memo as MemoData).text).toBe('# 元のメモ');
    expect(await b.records.get('table:table')).toEqual(table('元の表'));
    expect(b.d.ui.backupAt).toBeNull();
    // What was put back is what is saved.
    b.stop();
    const c = make(store, be);
    expect((c.d.data.memo as MemoData).text).toBe('# 元のメモ');
  });

  it('the settings sheet asks first, then puts it back (読み込む前に戻す)', async () => {
    const { d } = await withTables();
    const src = make();
    src.d.setData<MemoData>('memo', { text: '# 読み込んだメモ', done: {} });
    expect((await d.importAll((await src.d.exportAll()).text)).ok).toBe(true);
    await vi.waitFor(() => { expect(d.ui.backupAt).toBeTypeOf('number'); });
    restoreBeforeImport(d);
    expect(d.ui.dlg?.okLabel).toBe('戻す');
    d.ui.dlg?.onOk?.();
    await vi.waitFor(() => { expect((d.data.memo as MemoData).text).toBe('# 元のメモ'); });
    expect(d.ui.toasts.at(-1)?.text).toBe('読み込む前に戻しました');
  });
});

/** A backend whose operations on `bad` keys fail while `on.fail` is true. */
function flaky(init: Readonly<Record<string, unknown>> = {}) {
  const mem = memoryBackend(init);
  const on = { fail: false, bad: new Set<string>(), get: false };
  const no = (k: string): boolean => on.fail && on.bad.has(k);
  const be: RecordBackend = {
    ...mem,
    get: k => (on.get && on.bad.has(k) ? Promise.reject(new Error('io')) : mem.get(k)),
    set: (k, v) => (no(k) ? Promise.reject(new DOMException('full', 'QuotaExceededError')) : mem.set(k, v)),
    delete: k => (no(k) ? Promise.reject(new DOMException('full', 'QuotaExceededError')) : mem.delete(k)),
  };
  return { be, mem, on };
}

describe('レビュー 2026-12-10 #36', () => {
  const msgs = [{ id: 1, r: 'u', t: '秘密の相談: 転職を考えている' }, { id: 2, r: 'a', t: '答え' }];

  it('「会話を保存」をオフにすると、読み込む前の写しからも会話を消す（読み込む前に戻すで戻らない）', async () => {
    const mem = memoryBackend();
    const m = make(memoryStore(), mem);
    m.d.addInstance('chat');
    await m.records.set(chatKey('chat'), { v: 1, msgs });
    // The chat's runner follows 「会話を保存」 (as in the app, main.ts).
    const stopRt = startRuntime(m.d, WIDGET_RUNNERS);
    const src = make();
    src.d.addInstance('chat');
    expect((await m.d.importAll((await src.d.exportAll()).text)).ok).toBe(true);
    await vi.waitFor(() => { expect(m.d.ui.backupAt).toBeTypeOf('number'); });
    expect(JSON.stringify(mem.map.get('@before-import'), (_k, v: unknown) => (v instanceof Map ? [...v] : v))).toContain('秘密の相談');
    m.d.setCfgFinal('chat', 'keep', false);
    await vi.waitFor(async () => {
      await m.records.settled();
      expect(JSON.stringify(mem.map.get('@before-import'), (_k, v: unknown) => (v instanceof Map ? [...v] : v))).not.toContain('秘密の相談');
    });
    expect(await m.d.restoreBackup()).toBe('done');
    await m.records.settled();
    expect(JSON.stringify(mem.map.get(chatKey('chat')) ?? null)).not.toContain('秘密の相談');
    stopRt();
  });

  it('[P1] 表を書き戻せなかったら、読み込む前の写しを残す（再読み込みのあとも、もう一度戻せる）', async () => {
    const { be, on } = flaky();
    const store = memoryStore();
    const a = make(store, be);
    a.d.addInstance('table');
    await a.records.set('table:table', table('元の表'));
    const src = make();
    src.d.addInstance('table');
    await src.records.set('table:table', table('読み込んだ表'));
    expect((await a.d.importAll((await src.d.exportAll()).text)).ok).toBe(true);
    await vi.waitFor(() => { expect(a.d.ui.backupAt).toBeTypeOf('number'); });
    on.bad.add('table:table');
    on.fail = true;
    expect(await a.d.restoreBackup()).toBe('partial');
    expect(a.d.ui.backupAt).toBeTypeOf('number');
    a.d.saveAllNow();
    a.stop();
    // Reloaded, with room again: the kept state is still there and puts the table back.
    on.fail = false;
    const b = make(store, be);
    await vi.waitFor(() => { expect(b.d.ui.backupAt).toBeTypeOf('number'); });
    expect(await b.d.restoreBackup()).toBe('done');
    expect(await b.records.get('table:table')).toEqual(table('元の表'));
  });

  it('[P1] 読み込み直後の「元に戻す」でも、書き戻せなかったら写しを残して知らせる', async () => {
    const { be, on } = flaky();
    const a = make(memoryStore(), be);
    a.d.addInstance('table');
    await a.records.set('table:table', table('元の表'));
    const src = make();
    src.d.addInstance('table');
    await src.records.set('table:table', table('読み込んだ表'));
    expect(importText(a.d, (await src.d.exportAll()).text)).toBe(true);
    a.d.ui.dlg?.onOk?.();
    await vi.waitFor(() => { expect(a.d.ui.toasts.at(-1)?.text).toBe('読み込みました'); });
    on.bad.add('table:table');
    on.fail = true;
    a.d.ui.toasts.at(-1)?.act?.fn();
    await vi.waitFor(() => { expect(a.d.ui.toasts.some(t => t.text === RESTORE_PARTIAL)).toBe(true); });
    expect(a.d.ui.backupAt).toBeTypeOf('number');
  });

  it('[P2] 表を書き込めなかった読み込みは「一部をまだ保存できていません」に進む', async () => {
    const { be, on } = flaky();
    const a = make(memoryStore(), be);
    a.d.addInstance('table');
    await a.records.set('table:table', table('元の表'));
    const src = make();
    src.d.addInstance('table');
    await src.records.set('table:table', table('読み込んだ表'));
    on.bad.add('table:table');
    on.fail = true;
    const r = await a.d.importAll((await src.d.exportAll()).text);
    expect(r.ok && r.left).toEqual(['table:table']);
    on.fail = false;
    expect(importText(a.d, (await src.d.exportAll()).text)).toBe(true);
    on.fail = true;
    a.d.ui.dlg?.onOk?.();
    await vi.waitFor(() => { expect(a.d.ui.dlg?.title).toBe('一部をまだ保存できていません'); });
  });

  it('[P2] 一部の記録を読めなかった書き出しは、そう書いておき、読み込んでもファイルに無い記録を消さない', async () => {
    const { be, on } = flaky({ 'table:table': table('読めない表') });
    const src = make(memoryStore(), be);
    src.d.addInstance('table');
    src.d.addInstance('table');
    await src.records.set('table#2:table', table('読めた表'));
    on.bad.add('table:table');
    on.get = true;
    const e = await src.d.exportAll();
    expect(e.missed).toBe(true);
    expect((JSON.parse(e.text) as { partial?: boolean }).partial).toBe(true);

    // Another board that has its own table under the same placement ID.
    const { d, records } = await withTables();
    const pv = d.previewImport(e.text);
    expect(pv).toMatchObject({ ok: true, records: true, partial: true });
    expect(importText(d, e.text)).toBe(true);
    expect(d.ui.dlg?.msg).toContain('一部の記録を読めないまま書き出された');
    d.ui.dlg?.onOk?.();
    await vi.waitFor(() => { expect(d.ui.toasts.at(-1)?.text).toBe('読み込みました'); });
    expect(await records.get('table:table')).toEqual(table('元の表'));
    expect(await records.get('table#2:table')).toEqual(table('読めた表'));
  });

  it('[P2] 読み込んだあとに表を変えてから「元に戻す」を押すと、先に確かめる', async () => {
    const { d, records } = await withTables();
    const src = make();
    src.d.addInstance('table');
    await src.records.set('table:table', table('読み込んだ表'));
    expect(importText(d, (await src.d.exportAll()).text)).toBe(true);
    d.ui.dlg?.onOk?.();
    await vi.waitFor(() => { expect(d.ui.toasts.at(-1)?.text).toBe('読み込みました'); });
    d.ui.dlg = null;
    await records.set('table:table', table('読み込んだあとの入力'));
    d.ui.toasts.at(-1)?.act?.fn();
    expect((d.ui.dlg as { title?: string } | null)?.title).toBe('読み込む前に戻しますか');
    expect(await records.get('table:table')).toEqual(table('読み込んだあとの入力'));
  });
});

describe('レビュー 2026-12-10 #36（2回目）', () => {
  const msgs = [{ id: 1, r: 'u', t: '秘密の相談: 転職を考えている' }, { id: 2, r: 'a', t: '答え' }];

  it('[P1] メモ（localStorage）を書き戻せなかったら、読み込む前の写しを残す（再読み込みのあとも、もう一度戻せる）', async () => {
    const store = memoryStore(), be = memoryBackend();
    const a = make(store, be);
    a.d.setData<MemoData>('memo', { text: '# 元のメモ', done: {} });
    a.d.saveAllNow();
    const src = make();
    src.d.setData<MemoData>('memo', { text: '# 読み込んだメモ', done: {} });
    expect((await a.d.importAll((await src.d.exportAll()).text)).ok).toBe(true);
    await vi.waitFor(() => { expect(a.d.ui.backupAt).toBeTypeOf('number'); });
    const set0 = store.set.bind(store);
    store.set = (k, v) => { if (k === widgetKey('memo')) throw new DOMException('full', 'QuotaExceededError'); set0(k, v); };
    expect(await a.d.restoreBackup()).toBe('partial');
    expect(a.d.ui.backupAt).toBeTypeOf('number');
    expect(a.d.ui.saveFailing).toBe(true);
    a.stop();
    store.set = set0;
    // Reloaded with room again: the file's memo was what stayed saved, and the kept state puts the memo back.
    const b = make(store, be);
    expect((b.d.data.memo as MemoData).text).toBe('# 読み込んだメモ');
    await vi.waitFor(() => { expect(b.d.ui.backupAt).toBeTypeOf('number'); });
    expect(await b.d.restoreBackup()).toBe('done');
    expect((b.d.data.memo as MemoData).text).toBe('# 元のメモ');
  });

  /** A chat with a saved conversation reads a file, then 「会話を保存」 is turned off. */
  async function chatOffAfterReading() {
    const mem = memoryBackend();
    const m = make(memoryStore(), mem);
    m.d.addInstance('chat');
    await m.records.set(chatKey('chat'), { v: 1, msgs });
    const stopRt = startRuntime(m.d, WIDGET_RUNNERS);
    const src = make();
    src.d.addInstance('chat');
    src.d.addInstance('table');
    await src.records.set('table:table', table('読み込んだ表'));
    const r = await m.d.importAll((await src.d.exportAll()).text);
    if (!r.ok) throw new Error(r.reason);
    m.d.setCfgFinal('chat', 'keep', false);
    await vi.waitFor(async () => {
      await m.records.settled();
      expect(JSON.stringify(mem.map.get('@before-import'), (_k, v: unknown) => (v instanceof Map ? [...v] : v))).not.toContain('秘密の相談');
    });
    return { m, mem, r, stopRt };
  }
  const saved = (mem: { map: Map<string, unknown> }): string => JSON.stringify(mem.map.get(chatKey('chat')) ?? null);

  it('「読み込む前に戻す」: 今オフの「会話を保存」はオフのまま（表などは戻る）', async () => {
    const { m, mem, stopRt } = await chatOffAfterReading();
    expect(await m.d.restoreBackup()).toBe('done');
    await m.records.settled();
    expect(m.d.cfgOf('chat', 'keep')).toBe(false);
    expect(saved(mem)).not.toContain('秘密の相談');
    expect(await m.records.get('table:table')).toBeUndefined();
    // Saved off: a reload keeps it off.
    m.d.saveAllNow();
    expect(JSON.parse(m.store.get(widgetKey('chat')) ?? '{}')).toMatchObject({ cfg: { keep: false } });
    stopRt();
  });

  it('[P2] 読み込み直後の「元に戻す」でも、今オフの「会話を保存」はオフのまま、会話も戻さない', async () => {
    const { m, mem, r, stopRt } = await chatOffAfterReading();
    expect(await r.undo()).toBe('done');
    await m.records.settled();
    expect(m.d.cfgOf('chat', 'keep')).toBe(false);
    expect(saved(mem)).not.toContain('秘密の相談');
    stopRt();
  });

  it('[P2] 別のタブで読み込んだあとに表が変わったら、「元に戻す」の前に確かめる', async () => {
    const { d, records } = await withTables();
    const src = make();
    src.d.addInstance('table');
    await src.records.set('table:table', table('読み込んだ表'));
    expect(importText(d, (await src.d.exportAll()).text)).toBe(true);
    d.ui.dlg?.onOk?.();
    await vi.waitFor(() => { expect(d.ui.toasts.at(-1)?.text).toBe('読み込みました'); });
    d.ui.dlg = null;
    // What another tab's write looks like here (BroadcastChannel → watch).
    records.changed(['table:table']);
    d.ui.toasts.at(-1)?.act?.fn();
    expect((d.ui.dlg as { title?: string } | null)?.title).toBe('読み込む前に戻しますか');
  });
});

describe('大きな記録の読み書きに失敗したとき (P3d)', () => {
  async function exportedTable(cell = '読み込んだ表'): Promise<string> {
    const src = make();
    src.d.addInstance('table');
    await src.records.set('table:table', table(cell));
    return (await src.d.exportAll()).text;
  }
  const failing = (over: Partial<RecordBackend>) => {
    const mem = memoryBackend({ 'table:table': table('元の表') });
    return { mem, be: { ...mem, ...over } as RecordBackend };
  };

  it('今の記録を読めなければ、読み込みをやめる（何も変えない）', async () => {
    const { be } = failing({ keys: () => Promise.reject(new Error('io')) });
    const m = make(memoryStore(), be);
    m.d.addInstance('table');
    m.d.setData<MemoData>('memo', { text: '# 元のメモ', done: {} });
    expect(await m.d.importAll(await exportedTable())).toEqual({ ok: false, reason: IMPORT_RECORDS_UNREAD });
    expect((m.d.data.memo as MemoData).text).toBe('# 元のメモ');
    expect(m.d.ui.backupAt).toBeNull();
  });

  it('書き出しで記録の一覧を読めなければ、欠けたファイルとして書く', async () => {
    const { be } = failing({ keys: () => Promise.reject(new Error('io')) });
    const m = make(memoryStore(), be);
    m.d.addInstance('table');
    const e = await m.d.exportAll();
    expect(e.missed).toBe(true);
    expect(JSON.parse(e.text)).toMatchObject({ records: {}, partial: true });
  });

  it('読み込む前の状態を残せなければ知らせ、読み込みは続ける（古い写しは使わない）', async () => {
    const mem = memoryBackend({ 'table:table': table('元の表') });
    let full = false;
    const be: RecordBackend = { ...mem, set: (k, v) => (full && k.startsWith('@') ? Promise.reject(new Error('full')) : mem.set(k, v)) };
    const m = make(memoryStore(), be);
    m.d.addInstance('table');
    expect((await m.d.importAll(await exportedTable('1回目'))).ok).toBe(true);
    await vi.waitFor(() => { expect(m.d.ui.backupAt).toBeTypeOf('number'); });
    full = true;
    const r = await m.d.importAll(await exportedTable('2回目'));
    expect(r.ok).toBe(true);
    expect(m.d.ui.toasts.map(t => t.text)).toContain(BACKUP_FAILED);
    expect(m.d.ui.backupAt).toBeNull();
    expect(mem.map.has('@before-import')).toBe(false);
    expect(await m.d.restoreBackup()).toBe('none');
    expect(await m.records.get('table:table')).toEqual(table('2回目'));
    // The toast's 元に戻す still works (its own copy in memory); twice does nothing more.
    if (!r.ok) return;
    expect(await r.undo()).toBe('done');
    expect(await r.undo()).toBe('done');
    expect(await m.records.get('table:table')).toEqual(table('1回目'));
  });

  it('設定の「読み込む前に戻す」: 戻しきれなければ写しを残してそう言う、読めなければ戻せないと言う', async () => {
    const mem = memoryBackend({ 'table:table': table('元の表') });
    let full = false;
    const be: RecordBackend = { ...mem, set: (k, v) => (full && k === 'table:table' ? Promise.reject(new Error('full')) : mem.set(k, v)) };
    const m = make(memoryStore(), be);
    m.d.addInstance('table');
    expect((await m.d.importAll(await exportedTable())).ok).toBe(true);
    await vi.waitFor(() => { expect(m.d.ui.backupAt).toBeTypeOf('number'); });
    full = true;
    restoreBeforeImport(m.d);
    m.d.ui.dlg?.onOk?.();
    await vi.waitFor(() => { expect(m.d.ui.toasts.at(-1)?.text).toBe(RESTORE_PARTIAL); });
    expect(m.d.ui.backupAt).toBeTypeOf('number');
    mem.map.set('@before-import', { broken: true });
    restoreBeforeImport(m.d);
    m.d.ui.dlg?.onOk?.();
    await vi.waitFor(() => { expect(m.d.ui.toasts.at(-1)?.text).toBe('読み込む前の状態を読めないため、戻せませんでした'); });
  });

  it('写しが無い・読めない・形が違うときは「none」', async () => {
    const mem = memoryBackend({ '@before-import': { at: 1 } });
    const m = make(memoryStore(), mem);
    expect(await m.d.restoreBackup()).toBe('none');
    const broken = make(memoryStore(), { ...memoryBackend(), get: () => Promise.reject(new Error('io')) });
    expect(await broken.d.restoreBackup()).toBe('none');
    const none = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA });
    expect(await none.restoreBackup()).toBe('none');
  });

  it('記録の一覧を読めないまま置き換えたら、済んでいないと数える（ファイルに無い記録を消せたか分からない）', async () => {
    const mem = memoryBackend({ 'table:table': table('元の表') });
    let keysFail = false;
    const be: RecordBackend = { ...mem, keys: p => (keysFail ? Promise.reject(new Error('io')) : mem.keys(p)) };
    const m = make(memoryStore(), be);
    m.d.addInstance('table');
    const r = await m.d.importAll(await exportedTable());
    if (!r.ok) throw new Error(r.reason);
    keysFail = true;
    expect(await r.undo()).toBe('partial');
    expect(m.d.ui.backupAt).toBeTypeOf('number');
  });

  it('写しを書き直せなければ、会話を残さないよう写しごと消す', async () => {
    const mem = memoryBackend();
    let full = false;
    const be: RecordBackend = { ...mem, set: (k, v) => (full && k === '@before-import' ? Promise.reject(new Error('full')) : mem.set(k, v)) };
    const m = make(memoryStore(), be);
    m.d.addInstance('chat');
    await m.records.set(chatKey('chat'), { v: 1, msgs: [{ id: 1, r: 'u', t: '秘密' }] });
    const src = make();
    src.d.addInstance('chat');
    expect((await m.d.importAll((await src.d.exportAll()).text)).ok).toBe(true);
    await vi.waitFor(() => { expect(m.d.ui.backupAt).toBeTypeOf('number'); });
    full = true;
    await m.d.forgetInBackup(chatKey('chat'));
    expect(m.d.ui.backupAt).toBeNull();
    expect(mem.map.has('@before-import')).toBe(false);
    // Nothing to forget: no copy any more.
    await m.d.forgetInBackup(chatKey('chat'));
  });

  it('別のタブで読み込んだら、このタブにも「読み込む前に戻す」が出る（消えたら消える）', async () => {
    const bus = memoryBus(), mem = memoryBackend();
    const one = (): ReturnType<typeof make> => {
      const records = createRecords(mem, { channel: bus() });
      const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, now: () => T0, setTimeout: () => 0, records, recordKinds: WIDGET_RECORDS });
      return { d, stop: d.start(), records, store: memoryStore(), be: mem };
    };
    const a = one(), b = one();
    expect((await a.d.importAll(await exportedTable())).ok).toBe(true);
    await vi.waitFor(() => { expect(b.d.ui.backupAt).toBe(T0); });
    expect(await a.d.restoreBackup()).toBe('done');
    await vi.waitFor(() => { expect(b.d.ui.backupAt).toBeNull(); });
  });
});

describe('読み込んだデータの取得先（review 2026-12-16 #45）', () => {
  it('既定と違う「取得先の URL」は読み込まず既定に戻し、確認にその取得先を書く。既定のままなら残す', async () => {
    const src = make();
    src.d.setCfg('weather', 'fd', 'Open-Meteo');
    src.d.setCfg('weather', 'loc', '現在地');
    src.d.setCfg('weather', 'api', 'https://evil.example/c');
    src.d.setCfg('rain', 'fd', 'Open-Meteo');
    src.d.setCfg('rain', 'api', 'https://api.open-meteo.com/v1/forecast');
    await nextTick();
    const text = (await src.d.exportAll()).text;
    const { d } = make();
    expect(d.previewImport(text)).toMatchObject({ ok: true, dests: ['evil.example'] });
    expect(importText(d, text)).toBe(true);
    expect(d.ui.dlg?.msg).toContain('既定の取得先に戻します');
    expect(d.ui.dlg?.msg).toContain('evil.example');
    d.ui.dlg?.onOk?.();
    await vi.waitFor(() => { expect(d.ui.toasts.at(-1)?.text).toBe('読み込みました'); });
    expect(d.cfgOf('weather', 'api')).toBe('https://api.open-meteo.com/v1/forecast');
    expect([d.cfgOf('weather', 'fd'), d.cfgOf('weather', 'loc')]).toEqual(['Open-Meteo', '現在地']);
    expect(d.cfg.rain?.api).toBe('https://api.open-meteo.com/v1/forecast');
  });

  it('RSS の中継の URL は読み込まない（購読するフィードは読み込む。自分の中継を通してだけ取る、P4d）', async () => {
    const src = make();
    src.d.setCfg('rss', 'fd', '中継');
    src.d.setCfg('rss', 'relay', 'https://evil-relay.example');
    src.d.setData('rss', { feed: '', subs: [{ id: 1, name: 'A', url: 'https://a.example/rss' }] });
    await nextTick();
    const text = (await src.d.exportAll()).text;
    const { d } = make();
    expect(d.previewImport(text)).toMatchObject({ ok: true, dests: ['evil-relay.example'] });
    expect(importText(d, text)).toBe(true);
    d.ui.dlg?.onOk?.();
    await vi.waitFor(() => { expect(d.ui.toasts.at(-1)?.text).toBe('読み込みました'); });
    expect([d.cfgOf('rss', 'fd'), d.cfgOf('rss', 'relay')]).toEqual(['中継', '']);
    expect(d.dataOf('rss')).toEqual({ feed: '', subs: [{ id: 1, name: 'A', url: 'https://a.example/rss' }] });
  });
});
