import { describe, expect, it, vi } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { createRecords, memoryBackend, memoryBus, type RecordChannel } from '../../app/store/records';
import { WIDGET_DATA } from '../index';
import {
  TABLE_MAX_COLS, TABLE_MAX_ROWS, addCol, addRow, cellView, colName, cycFixC, cycFixR, cycFmt, delCol, delRow, initialTable, moveTarget,
  escapedCells, escapedNote, readTable, safeCell, tableFile, tableRecord, tableText,
} from './table';
import { editCell, select, tableAddRow, tableDelCol, tableDelRow, tableKey, tableOf, tableRec } from './status';

const NOW = new Date(2026, 10, 19, 10, 24, 36).getTime();
function dash(backend = memoryBackend(), channel?: RecordChannel) {
  const records = createRecords(backend, channel ? { channel } : {});
  const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, now: () => NOW, records, setTimeout: () => 0 });
  return { d, backend, records };
}

describe('表: 計算', () => {
  it('starts with the prototype table', () => {
    expect(initialTable()).toEqual({ rows: [['品目', '数量', '単価'], ['りんご', '3', '120'], ['みかん', '5', '80'], ['ぶどう', '1', '450']], fixR: 1, fixC: 0, fmt: 'CSV' });
  });
  it('names columns like a spreadsheet', () => {
    expect([0, 1, 25, 26, 27, 51, 52].map(colName)).toEqual(['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA']);
  });
  it('writes CSV (quoted cells, CRLF), TSV (tabs and breaks to spaces) and Markdown (escaped bars)', () => {
    const rows = [['a,b', 'say "hi"', 'x'], ['1\n2', 'p|q', '\t']];
    expect(tableText(rows, 'CSV')).toBe('"a,b","say ""hi""",x\r\n"1\n2",p|q,\'\t');
    expect(tableText(rows, 'TSV')).toBe('a,b\tsay "hi"\tx\n1 2\tp|q\t ');
    expect(tableText(rows, 'MD')).toBe('| a,b | say "hi" | x |\n| --- | --- | --- |\n| 1 2 | p\\|q | \t |');
    // A backslash is escaped too, so a cell 「a\|b」 or one ending in 「\」 does not break the columns (CodeQL).
    expect(tableText([['a\\|b', 'c\\'], ['', '']], 'MD')).toBe('| a\\\\\\|b | c\\\\ |\n| --- | --- |\n|  |  |');
  });
  it('cells a spreadsheet would run as a formula get a quote mark in front (CSV injection, レビュー 2026-12-04 #28); numbers stay', () => {
    const rows = [['=HYPERLINK("https://example.invalid","click")', '+1+1', '@SUM(1)', '-cmd', '-5', '+3.5', 'a=b']];
    expect(tableText(rows, 'CSV')).toBe(`"'=HYPERLINK(""https://example.invalid"",""click"")",'+1+1,'@SUM(1),'-cmd,-5,+3.5,a=b`);
    expect(tableText(rows, 'TSV')).toBe(`'=HYPERLINK("https://example.invalid","click")\t'+1+1\t'@SUM(1)\t'-cmd\t-5\t+3.5\ta=b`);
    expect(tableText([['\r=1']], 'CSV')).toBe(`"'\r=1"`);
    expect(safeCell('=1')).toBe("'=1");
    expect(safeCell('ふつう')).toBe('ふつう');
    // The file is the same text (with the BOM).
    expect(tableFile({ ...initialTable(), rows }).body).toContain("'+1+1");
  });
  it('counts the cells that get the quote mark (said with the copy and the file; review 2026-12-05 #28)', () => {
    const rows = [['品目', '電話'], ['- 牛乳', '+81 90-0000-0000'], ['-5', '=1+1'], ['a\t=b', 'ふつう']];
    expect(escapedCells(rows, 'CSV')).toBe(3);
    // TSV turns the tab into a space first: 「a =b」 starts with 「a」.
    expect(escapedCells(rows, 'TSV')).toBe(3);
    expect(escapedCells(rows, 'MD')).toBe(0);
    expect(escapedNote(3)).toBe('式に見える3個のセルの先頭に「\'」を付けました');
  });
  it('adds a BOM to the CSV file only', () => {
    expect(tableFile(initialTable()).body.startsWith('﻿品目,')).toBe(true);
    expect(tableFile({ ...initialTable(), fmt: 'MD' })).toMatchObject({ name: 'table.md', type: 'text/markdown;charset=utf-8' });
  });
  it('adds rows and columns next to the selection, else at the end', () => {
    const t = initialTable();
    expect(addRow(t, null)).toMatchObject({ sel: [4, 0] });
    expect(addRow(t, [1, 2]).t.rows[2]).toEqual(['', '', '']);
    expect(addCol(t, [0, 0]).t.rows[0]).toEqual(['品目', '', '数量', '単価']);
    expect(addCol(t, null).sel).toEqual([0, 3]);
  });
  it('never deletes the last row or column, and keeps the fixed counts within the table', () => {
    expect(delRow({ ...initialTable(), rows: [['a']] }, null)).toBeNull();
    expect(delCol({ ...initialTable(), rows: [['a'], ['b']] }, null)).toBeNull();
    const t = { ...initialTable(), fixR: 2, fixC: 2, rows: [['a', 'b'], ['c', 'd']] };
    expect(delRow(t, [0, 0])).toMatchObject({ at: 0, t: { fixR: 1, rows: [['c', 'd']] } });
    expect(delCol(t, null)).toMatchObject({ at: 1, t: { fixC: 1, rows: [['a'], ['c']] } });
  });
  it('cycles the fixed counts (0–2, at most the table) and the formats', () => {
    let t = initialTable();
    t = cycFixR(t); expect(t.fixR).toBe(2);
    t = cycFixR(t); expect(t.fixR).toBe(0);
    expect(cycFixC({ ...t, rows: [['a']] }).fixC).toBe(1);
    expect(cycFixC({ ...t, rows: [['a']], fixC: 1 }).fixC).toBe(0);
    expect([cycFmt(t).fmt, cycFmt(cycFmt(t)).fmt, cycFmt(cycFmt(cycFmt(t))).fmt]).toEqual(['TSV', 'MD', 'CSV']);
  });
  it('moves like the prototype: Tab wraps, past the end Tab/Enter add a row, Up stops at the top', () => {
    const t = initialTable();
    expect(moveTarget(t, 0, 2, 0, 1, true)).toEqual({ r: 1, c: 0, add: false });
    expect(moveTarget(t, 1, 0, 0, -1, false)).toEqual({ r: 0, c: 2, add: false });
    expect(moveTarget(t, 3, 2, 0, 1, true)).toEqual({ r: 4, c: 0, add: true });
    expect(moveTarget(t, 3, 0, 1, 0, false)).toBeNull();
    expect(moveTarget(t, 0, 0, -1, 0, false)).toBeNull();
  });
  it('marks fixed cells and the selected row and column', () => {
    const t = { ...initialTable(), fixC: 1 };
    expect(cellView(t, 0, 0, [2, 1])).toEqual({ cls: 'fr fc fx ', top: '0px', left: '0px', al: 'A1' });
    expect(cellView(t, 2, 1, [2, 1])).toEqual({ cls: 'on', top: 'auto', left: 'auto', al: 'B3' });
  });
});

describe('表: 保存の検証（往復・負 fixture・版）', () => {
  it('round-trips', () => {
    const t = { ...initialTable(), fixC: 1, fmt: 'MD' as const };
    expect(readTable(structuredClone(tableRecord(t)))).toEqual({ state: 'ok', value: t });
  });
  it('drops unknown items, pads ragged rows, turns bad cells into empty ones, clamps the fixed counts', () => {
    const r = readTable({ v: 1, rows: [['a', 1, null], ['b'], 'x'], fixR: 9, fixC: -1, fmt: 'XLS', sel: [1, 1], extra: true });
    expect(r).toEqual({ state: 'ok', value: { rows: [['a', '1', ''], ['b', '', '']], fixR: 2, fixC: 0, fmt: 'CSV' } });
  });
  it('applies the limits', () => {
    const big = readTable({ v: 1, rows: Array.from({ length: TABLE_MAX_ROWS + 5 }, () => new Array(TABLE_MAX_COLS + 3).fill('x'.repeat(3000))), fixR: 0, fixC: 0, fmt: 'CSV' });
    if (big.state !== 'ok') throw new Error('not read');
    expect(big.value.rows.length).toBe(TABLE_MAX_ROWS);
    expect(big.value.rows[0]?.length).toBe(TABLE_MAX_COLS);
    expect(big.value.rows[0]?.[0]?.length).toBe(2000);
  });
  it('does not read another version or a broken value (kept, not written over)', () => {
    expect(readTable({ v: 2, rows: [['a']] })).toEqual({ state: 'locked' });
    expect(readTable('x')).toEqual({ state: 'locked' });
    expect(readTable(undefined)).toEqual({ state: 'none' });
  });
});

describe('表: 非同期の記録の保存先', () => {
  it('reads once, starts from the prototype table when nothing is saved, and writes only after a change', async () => {
    const { d, backend, records } = dash();
    tableRec.ensure(d, 'table');
    await tableRec.ready(d, 'table');
    expect(tableOf(d, 'table').rows[1]).toEqual(['りんご', '3', '120']);
    expect(backend.map.size).toBe(0);
    editCell(d, 'table', 1, 1, '4');
    await records.settled();
    expect(backend.map.get(tableKey('table'))).toMatchObject({ v: 1, rows: [['品目', '数量', '単価'], ['りんご', '4', '120'], ['みかん', '5', '80'], ['ぶどう', '1', '450']] });
    // Nothing goes to the section (localStorage) — the record is large.
    expect(JSON.stringify(d.data.table ?? null)).not.toContain('りんご');
  });
  it('when the saved table cannot be read (the store fails), it is not written over in this session', async () => {
    const mem = memoryBackend({ [tableKey('table')]: tableRecord({ ...initialTable(), rows: [['保存した表']] }) });
    const { d } = dash({ ...mem, get: () => Promise.reject(new Error('io')) });
    tableRec.ensure(d, 'table');
    await tableRec.ready(d, 'table');
    expect(tableRec.ensure(d, 'table').locked).toBe(true);
    editCell(d, 'table', 0, 0, '書き換え');
    await new Promise(r => setTimeout(r, 0));
    expect((mem.map.get(tableKey('table')) as { rows: string[][] }).rows).toEqual([['保存した表']]);
  });
  it('a reload reads the saved table; two placements keep their own tables', async () => {
    const backend = memoryBackend();
    const a = dash(backend);
    tableRec.ensure(a.d, 'table');
    await tableRec.ready(a.d, 'table');
    editCell(a.d, 'table', 0, 0, '名前');
    await a.records.settled();
    const b = dash(backend);
    tableRec.ensure(b.d, 'table');
    tableRec.ensure(b.d, 'table#2');
    await tableRec.ready(b.d, 'table');
    await tableRec.ready(b.d, 'table#2');
    expect(tableOf(b.d, 'table').rows[0]?.[0]).toBe('名前');
    expect(tableOf(b.d, 'table#2').rows[0]?.[0]).toBe('品目');
  });
  it('タブ間（P3d）: a change in one tab appears in the other tab, which does not write it back (review 2026-12-04 #28・#33)', async () => {
    const backend = memoryBackend();
    const ch = memoryBus();
    const a = dash(backend, ch());
    const b = dash(backend, ch());
    for (const x of [a, b]) { tableRec.ensure(x.d, 'table'); await tableRec.ready(x.d, 'table'); }
    let writesB = 0;
    const set = backend.set.bind(backend);
    editCell(a.d, 'table', 1, 1, '9');
    await a.records.settled();
    backend.set = (k, v) => { writesB++; return set(k, v); };
    await vi.waitFor(() => { expect(tableOf(b.d, 'table').rows[1]?.[1]).toBe('9'); });
    await b.records.settled();
    expect(writesB).toBe(0);
    // B goes on from A's table: a later change in B keeps A's cell (the whole table was replaced before).
    editCell(b.d, 'table', 2, 1, '6');
    await b.records.settled();
    await vi.waitFor(() => { expect(tableOf(a.d, 'table').rows[2]?.[1]).toBe('6'); });
    expect((backend.map.get(tableKey('table')) as { rows: string[][] }).rows.map(r => r[1])).toEqual(['数量', '9', '6', '1']);
  });
  it('タブ間（P3d）: the other tab removing the record (back to the first table) and an unreadable record from a newer tab', async () => {
    const backend = memoryBackend();
    const ch = memoryBus();
    const a = dash(backend, ch());
    const b = dash(backend, ch());
    for (const x of [a, b]) { tableRec.ensure(x.d, 'table'); await tableRec.ready(x.d, 'table'); }
    editCell(a.d, 'table', 0, 0, 'A');
    await vi.waitFor(() => { expect(tableOf(b.d, 'table').rows[0]?.[0]).toBe('A'); });
    await a.records.delete(tableKey('table'));
    await vi.waitFor(() => { expect(tableOf(b.d, 'table').rows[0]?.[0]).toBe('品目'); });
    await a.records.set(tableKey('table'), { v: 9, rows: 'future' });
    await vi.waitFor(() => { expect(b.d.ui.toasts.map(x => x.text)).toContain('保存された表を読めません。上書きせずに残しています'); });
    editCell(b.d, 'table', 0, 0, 'x');
    await b.records.settled();
    expect(backend.map.get(tableKey('table'))).toEqual({ v: 9, rows: 'future' });
  });
  it('keeps an unreadable record: shows a warning and never writes over it', async () => {
    const backend = memoryBackend({ [tableKey('table')]: { v: 9, rows: 'future' } });
    const { d, records } = dash(backend);
    tableRec.ensure(d, 'table');
    await tableRec.ready(d, 'table');
    expect(d.ui.toasts.map(x => x.text)).toContain('保存された表を読めません。上書きせずに残しています');
    editCell(d, 'table', 0, 0, 'x');
    await records.settled();
    expect(backend.map.get(tableKey('table'))).toEqual({ v: 9, rows: 'future' });
  });
  it('「元に戻す」 of a deleted row brings back only that row (later edits stay)', async () => {
    const { d } = dash();
    tableRec.ensure(d, 'table');
    await tableRec.ready(d, 'table');
    select(d, 'table', [1, 0]);
    tableDelRow(d, 'table');
    editCell(d, 'table', 1, 0, 'もも');
    const undo = d.ui.toasts.find(x => x.text === '2行目を削除しました')?.act;
    undo?.fn();
    expect(tableOf(d, 'table').rows.map(r => r[0])).toEqual(['品目', 'りんご', 'もも', 'ぶどう']);
  });
  it('「元に戻す」 of a deleted column puts its cells back; adding a row selects it', async () => {
    const { d } = dash();
    tableRec.ensure(d, 'table');
    await tableRec.ready(d, 'table');
    tableDelCol(d, 'table');
    expect(tableAddRow(d, 'table')).toEqual([4, 0]);
    d.ui.toasts.find(x => x.text === 'C列を削除しました')?.act?.fn();
    expect(tableOf(d, 'table').rows.map(r => r[2])).toEqual(['単価', '120', '80', '450', '']);
  });
  it('refuses to delete the last row', () => {
    const { d } = dash();
    tableRec.set(d, 'table', { ...initialTable(), rows: [['a']] });
    tableDelRow(d, 'table');
    expect(d.ui.toasts.map(x => x.text)).toContain('最後の1行は消せません');
  });
});
