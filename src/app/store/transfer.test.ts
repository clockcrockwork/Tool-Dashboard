/**
 * P3d: 大きな記録（IndexedDB）の書き出し・読み込みと、読み込む前の状態の写し（1世代、再読み込みのあとも残る）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { Dashboard, DATA_LIMITS, IMPORT_LIMIT_REASON, IMPORT_REASONS } from './store';
import { memoryStore, type SectionStore } from './persist';
import { createRecords, memoryBackend, type RecordBackend } from './records';
import { WIDGET_DATA } from '../../widgets';
import { WIDGET_RECORDS } from '../../widgets/records';
import { initialTable, tableRecord } from '../../widgets/table/table';
import type { MemoData } from '../../widgets/memo/data';
import { exportCopy, restoreBeforeImport } from './sheets';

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
    expect(await b.d.restoreBackup()).toBe(true);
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
