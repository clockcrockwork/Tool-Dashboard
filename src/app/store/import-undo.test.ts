/**
 * review #3: 読み込みの「元に戻す」. A reading keeps a snapshot of every section (global, each placement's settings and
 * record, the bytes of locked sections) and the toast's 「元に戻す」 puts it back; the restored state is what stays saved.
 * The shared undo history (仕様書 7章) is not widened: records never enter it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { Dashboard } from './store';
import { GLOBAL_KEY, memoryStore, widgetKey, type SectionStore } from './persist';
import { EXPORT_SCOPE_NOTE, importFromClipboard, importFromFile } from './sheets';
import { DATA_LIMITS } from './store';
import { WIDGET_DATA } from '../../widgets';
import type { TodoData } from '../../widgets/todo/data';
import type { MemoData } from '../../widgets/memo/data';
import type { AgendaData } from '../../widgets/agenda/data';

const T0 = Date.UTC(2026, 10, 19, 1, 24, 36);
function make(store: SectionStore) {
  let t = T0;
  const d = new Dashboard({ store, dataDefs: WIDGET_DATA, now: () => (t += 1000), setTimeout: () => 0 });
  const stop = d.start();
  return { d, stop };
}
const bytes = (s: SectionStore): Record<string, string | null> => Object.fromEntries(s.keys().sort().map(k => [k, s.get(k)]));
const lastToast = (d: Dashboard) => d.ui.toasts[d.ui.toasts.length - 1];
function clipboardText(text: string): void {
  vi.stubGlobal('navigator', { clipboard: { readText: () => Promise.resolve(text) } });
}

afterEach(() => { vi.unstubAllGlobals(); });

/** Reads from the clipboard and answers the confirmation with 「置き換える」 (review 2026-12-04 #22). */
async function readAndConfirm(d: Dashboard): Promise<boolean> {
  if (!await importFromClipboard(d)) return false;
  const dlg = d.ui.dlg;
  d.ui.dlg = null;
  dlg?.onOk?.();
  return true;
}

/** A dashboard whose TODO, メモ, 予定 and layout were changed and saved, plus a section from a newer build (locked). */
async function saved() {
  const FUTURE = JSON.stringify({ v: 99, cfg: {}, data: { from: 'newer build' } });
  const store = memoryStore({ [widgetKey('links')]: FUTURE });
  const { d, stop } = make(store);
  d.setData<TodoData>('todo', { items: [{ id: 7, t: '元のTODO', done: false }] });
  d.setData<MemoData>('memo', { text: '# 元のメモ', done: {} });
  d.setData<AgendaData>('agenda', { events: [{ id: 3, ts: T0, hasTime: true, n: '元の予定', c: 'a1' }] });
  d.setCfg('todo', 'hide', true);
  d.setG('acc', 2);
  await nextTick();
  return { d, stop, store, FUTURE };
}

/** An export from another dashboard: different records, a second link placement, all sections valid. */
function otherExport(): string {
  const { d, stop } = make(memoryStore());
  d.setData<TodoData>('todo', { items: [{ id: 1, t: '読み込んだTODO', done: true }] });
  d.setData<MemoData>('memo', { text: '# 読み込んだメモ', done: {} });
  d.setData<AgendaData>('agenda', { events: [] });
  d.setG('acc', 4);
  d.addInstance('links');
  const json = d.exportJson();
  stop();
  return json;
}

describe('読み込み → 元に戻す (review #3)', () => {
  it('puts back TODO, メモ, 予定, settings and layout, and the saved bytes (locked sections included)', async () => {
    const { d, stop, store, FUTURE } = await saved();
    const before = bytes(store);
    expect(before[widgetKey('links')]).toBe(FUTURE);
    expect(d.lockedKeys()).toEqual([widgetKey('links')]);

    clipboardText(otherExport());
    expect(await readAndConfirm(d)).toBe(true);
    await nextTick();
    expect(d.dataOf<TodoData>('todo').items[0]?.t).toBe('読み込んだTODO');
    expect(d.dataOf<MemoData>('memo').text).toBe('# 読み込んだメモ');
    expect(d.dataOf<AgendaData>('agenda').events).toEqual([]);
    expect(d.g.order).toContain('links#2');
    expect(store.get(widgetKey('links'))).not.toBe(FUTURE);
    expect(store.get(widgetKey('links#2'))).not.toBeNull();
    expect(d.lockedKeys()).toEqual([]);

    const t = lastToast(d);
    expect(t).toMatchObject({ text: '読み込みました', act: { label: '元に戻す' } });
    t?.act?.fn();
    await nextTick();
    expect(lastToast(d)?.text).toBe('元に戻しました');

    // In memory.
    expect(d.dataOf<TodoData>('todo').items).toEqual([{ id: 7, t: '元のTODO', done: false }]);
    expect(d.dataOf<MemoData>('memo').text).toBe('# 元のメモ');
    expect(d.dataOf<AgendaData>('agenda').events[0]?.n).toBe('元の予定');
    expect(d.cfgOf('todo', 'hide')).toBe(true);
    expect(d.g.gs.acc).toBe(2);
    expect(d.g.order).not.toContain('links#2');
    expect(d.lockedKeys()).toEqual([widgetKey('links')]);
    // Saved bytes: exactly as before the reading (the newer build's section is back, the created one is gone).
    expect(bytes(store)).toEqual(before);

    // Later changes keep writing normally, and the locked section stays untouched.
    d.setData<MemoData>('memo', { text: '# 戻したあとに書いた', done: {} });
    await nextTick();
    expect(store.get(widgetKey('memo'))).toContain('戻したあとに書いた');
    expect(store.get(widgetKey('links'))).toBe(FUTURE);
    stop();

    // The restored state is what a reload reads.
    const { d: again, stop: stop2 } = make(store);
    expect(again.dataOf<TodoData>('todo').items[0]?.t).toBe('元のTODO');
    expect(again.dataOf<AgendaData>('agenda').events[0]?.n).toBe('元の予定');
    expect(again.g.gs.acc).toBe(2);
    stop2();
  });

  it('pressing 元に戻す twice restores once (a later change is not undone by the old toast)', async () => {
    const { d, stop } = await saved();
    clipboardText(otherExport());
    await readAndConfirm(d);
    await nextTick();
    const undo = d.ui.toasts.find(x => x.text === '読み込みました')?.act;
    undo?.fn();
    await nextTick();
    d.setData<MemoData>('memo', { text: '# その後', done: {} });
    undo?.fn();
    expect(d.ui.dlg).toBeNull();
    expect(d.dataOf<MemoData>('memo').text).toBe('# その後');
    stop();
  });

  it('keeps the shared history as it was: a reading neither adds to it nor is undone by Ctrl+Z', async () => {
    const { d, stop, store } = await saved();
    const couldUndo = d.canUndo;
    clipboardText(otherExport());
    await readAndConfirm(d);
    await nextTick();
    // Ctrl+Z after a reading has nothing from before it (that state was replaced as a whole).
    expect(d.canUndo).toBe(false);
    d.ui.toasts.find(x => x.text === '読み込みました')?.act?.fn();
    await nextTick();
    expect(d.canUndo).toBe(couldUndo);
    // The common undo still covers settings only, never records.
    expect(store.get(GLOBAL_KEY)).toContain('"acc":2');
    stop();
  });

  it('a refused reading changes nothing and offers no undo', async () => {
    const { d, stop, store } = await saved();
    const before = bytes(store);
    clipboardText('{"format":"lgd-dashboard","v":999}');
    expect(await importFromClipboard(d)).toBe(false);
    await nextTick();
    expect(lastToast(d)?.act).toBeNull();
    expect(bytes(store)).toEqual(before);
    stop();
  });

  it('changes after the reading: 元に戻す asks first, and キャンセル keeps them (review 2026-12-04 #22)', async () => {
    const { d, stop } = await saved();
    clipboardText(otherExport());
    await readAndConfirm(d);
    await nextTick();
    d.setData<MemoData>('memo', { text: '# 読み込んだあとに書いた', done: {} });
    d.ui.toasts.find(x => x.text === '読み込みました')?.act?.fn();
    expect(d.ui.dlg).toMatchObject({ title: '読み込む前に戻しますか', two: true, okLabel: '戻す' });
    d.ui.dlg = null; // キャンセル
    expect(d.dataOf<MemoData>('memo').text).toBe('# 読み込んだあとに書いた');
    d.ui.toasts.find(x => x.text === '読み込みました')?.act?.fn();
    const dlg = d.ui.dlg as { onOk?: () => void } | null;
    dlg?.onOk?.();
    await nextTick();
    expect(d.dataOf<MemoData>('memo').text).toBe('# 元のメモ');
    stop();
  });
});

describe('読み込みの確認と上限 (review 2026-12-04 #22)', () => {
  it('nothing changes until 置き換える; the confirmation says what the file brings and when it was written', async () => {
    const { d, stop, store } = await saved();
    const before = bytes(store);
    clipboardText(otherExport());
    expect(await importFromClipboard(d)).toBe(true);
    await nextTick();
    expect(bytes(store)).toEqual(before);
    expect(d.dataOf<TodoData>('todo').items[0]?.t).toBe('元のTODO');
    expect(d.ui.dlg).toMatchObject({ title: '読み込んで置き換えますか', two: true, bad: true, okLabel: '置き換える' });
    expect(d.ui.dlg?.msg).toMatch(/画面\d+・ウィジェット\d+、\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}に書き出したデータ/);
    d.ui.dlg = null; // キャンセル
    await nextTick();
    expect(bytes(store)).toEqual(before);
    stop();
  });

  it('a file is read through the same confirmation; a non-export file says so', async () => {
    const { d, stop } = await saved();
    const file = (t: string) => ({ size: t.length, text: () => Promise.resolve(t) });
    expect(await importFromFile(d, file(otherExport()))).toBe(true);
    expect(d.ui.dlg?.title).toBe('読み込んで置き換えますか');
    d.ui.dlg?.onOk?.();
    expect(d.dataOf<TodoData>('todo').items[0]?.t).toBe('読み込んだTODO');
    expect(await importFromFile(d, file('hello'))).toBe(false);
    expect(lastToast(d)?.text).toBe('このファイルは読み込めるデータではありません');
    expect(await importFromFile(d, { size: DATA_LIMITS.chars * 2 + 1, text: () => Promise.reject(new Error('not read')) })).toBe(false);
    expect(lastToast(d)?.text).toMatch(/大きすぎるため読み込めません/);
    stop();
  });

  it('refuses files with too many boards or placements before anything changes', async () => {
    const { d, stop, store } = await saved();
    const before = bytes(store);
    const o = JSON.parse(otherExport()) as { global: { groups: { id: string; n: string }[] }; widgets: Record<string, unknown> };
    const many = structuredClone(o);
    many.global.groups = Array.from({ length: DATA_LIMITS.boards + 1 }, (_, i) => ({ id: 'g' + String(i), n: 'B' + String(i) }));
    clipboardText(JSON.stringify(many));
    expect(await importFromClipboard(d)).toBe(false);
    expect(lastToast(d)?.text).toMatch(/大きすぎるため読み込めません/);
    const wide = structuredClone(o);
    for (let i = 2; i < DATA_LIMITS.placements + 3; i++) wide.widgets['todo#' + String(i)] = { v: 1, cfg: {}, data: { items: [] } };
    clipboardText(JSON.stringify(wide));
    expect(await importFromClipboard(d)).toBe(false);
    expect(d.ui.dlg).toBeNull();
    expect(bytes(store)).toEqual(before);
    stop();
  });
});

describe('再レビュー 2026-12-05 #22: 上限・BOM・含まれないもの・保存できなかったとき', () => {
  it('boards stop at the limit (U8), so what can be made can always be read back; boards already over it are kept', async () => {
    const { d, stop } = make(memoryStore());
    while (d.g.groups.length < DATA_LIMITS.boards) expect(d.addBoard()).not.toBeNull();
    expect(d.addBoard()).toBeNull();
    expect(lastToast(d)?.text).toBe('画面は50枚までです。これ以上追加できません');
    expect(d.g.groups).toHaveLength(DATA_LIMITS.boards);
    const json = d.exportJson();
    const { d: d2, stop: stop2 } = make(memoryStore());
    clipboardText(json);
    expect(await readAndConfirm(d2)).toBe(true);
    expect(d2.g.groups).toHaveLength(DATA_LIMITS.boards);
    stop(); stop2();
    // Over the limit already (an older build): nothing is cut.
    const many = Array.from({ length: DATA_LIMITS.boards + 3 }, (_, i) => ({ id: 'g' + String(i), n: '' }));
    const s = memoryStore({ [GLOBAL_KEY]: JSON.stringify({ v: 1, tourDone: true, groups: many }) });
    const { d: d3, stop: stop3 } = make(s);
    expect(d3.g.groups).toHaveLength(DATA_LIMITS.boards + 3);
    expect(d3.addBoard()).toBeNull();
    expect(d3.g.groups).toHaveLength(DATA_LIMITS.boards + 3);
    stop3();
  });

  it('placements stop at the same limit', () => {
    const { d, stop } = make(memoryStore());
    let n = 0;
    while (d.g.order.length < DATA_LIMITS.placements && n++ < 1000) d.addInstance('links');
    expect(d.g.order).toHaveLength(DATA_LIMITS.placements);
    expect(d.addInstance('links')).toBeNull();
    stop();
  });

  it('a file saved again by a text editor (with a BOM) is read', async () => {
    const { d, stop } = await saved();
    const file = (t: string) => ({ size: t.length, text: () => Promise.resolve(t) });
    expect(await importFromFile(d, file('﻿' + otherExport()))).toBe(true);
    expect(d.ui.dlg?.title).toBe('読み込んで置き換えますか');
    stop();
  });

  it('the confirmation says that the large records (tables, chats, sketches) are not in the file', async () => {
    const { d, stop } = await saved();
    clipboardText(otherExport());
    await importFromClipboard(d);
    expect(d.ui.dlg?.msg).toContain(EXPORT_SCOPE_NOTE);
    expect(EXPORT_SCOPE_NOTE).toContain('表・会話・スケッチ');
    stop();
  });

  it('when a section of the file cannot be saved (full): no 「読み込みました」; going back or keeping it is asked', async () => {
    const { d, stop, store } = await saved();
    const before = bytes(store);
    const full = store as SectionStore & { set: (k: string, v: string) => void };
    const set0 = full.set.bind(full);
    full.set = (k, v) => { if (k === widgetKey('memo')) throw new Error('quota'); set0(k, v); };
    clipboardText(otherExport());
    expect(await readAndConfirm(d)).toBe(true);
    expect(d.ui.toasts.map(t => t.text)).not.toContain('読み込みました');
    expect(d.ui.toasts.map(t => t.text)).not.toContain('容量がいっぱいで保存できません');
    expect(d.ui.dlg).toMatchObject({ title: '一部をまだ保存できていません', okLabel: '読み込む前に戻す', cancelLabel: 'このまま使う' });
    expect(d.ui.dlg?.msg).toContain('1件');
    // 読み込む前に戻す: everything as before (the memo was never replaced in the store).
    d.dialogOk();
    await nextTick();
    expect(d.dataOf<MemoData>('memo').text).toBe('# 元のメモ');
    full.set = set0;
    await nextTick();
    expect(bytes(store)[widgetKey('memo')]).toBe(before[widgetKey('memo')]);
    stop();
  });

  it('このまま使う: the file stays on screen, the warning offers ファイルに保存', async () => {
    const { d, stop, store } = await saved();
    const full = store as SectionStore & { set: (k: string, v: string) => void };
    const set0 = full.set.bind(full);
    full.set = (k, v) => { if (k === widgetKey('memo')) throw new Error('quota'); set0(k, v); };
    clipboardText(otherExport());
    await readAndConfirm(d);
    d.dialogCancel();
    expect(d.dataOf<MemoData>('memo').text).toBe('# 読み込んだメモ');
    expect(lastToast(d)).toMatchObject({ kind: 'warn', act: { label: 'ファイルに保存' } });
    expect(d.ui.toasts.map(t => t.text)).not.toContain('キャンセルしました');
    stop();
  });
});
