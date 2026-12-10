/**
 * P3d: 大きな記録（IndexedDB）の書き出し・読み込みと、読み込む前の状態の写し（1世代、再読み込みのあとも残る）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { Dashboard, DATA_LIMITS, IMPORT_LIMIT_REASON, IMPORT_REASONS } from './store';
import { memoryStore, type SectionStore } from './persist';
import { createRecords, memoryBackend, type RecordBackend } from './records';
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
