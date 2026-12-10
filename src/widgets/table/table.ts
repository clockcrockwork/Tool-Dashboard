/**
 * 表 (table) の計算. Prototype: Main.dc.html `table` (D()), `tbText()`, `tbMove()`, `tb` in `renderVals()`.
 *
 * 記録は文字列の2次元配列・固定行と固定列の数・書き出す形式（実装ガイド 6章 `table`）。大きくなるので区画ではなく非同期の記録の保存先
 * （IndexedDB、`<配置ID>:table`）に置く（開発フロー 4章「大きな記録」）。どのセルを選んでいるか（`tsel`）は保存しない。
 */
import { isNum, isObj, isStr } from '../shared/guards';
import type { RecRead } from '../shared/record';

export type TableFmt = 'CSV' | 'TSV' | 'MD';
export type TableRec = { rows: string[][]; fixR: number; fixC: number; fmt: TableFmt };
/** Selected cell [row, col] (not saved). */
export type TableSel = readonly [number, number] | null;

export const TABLE_REC_V = 1;
/** Limits (仕様書に無い。プロトタイプは上限なし): rows, columns, characters per cell. */
export const TABLE_MAX_ROWS = 500;
export const TABLE_MAX_COLS = 52;
export const TABLE_CELL_LEN = 2000;
export const TABLE_LOCKED = '保存された表を読めません。上書きせずに残しています';

/** プロトタイプ `D()` の `table`. */
export function initialTable(): TableRec {
  return { rows: [['品目', '数量', '単価'], ['りんご', '3', '120'], ['みかん', '5', '80'], ['ぶどう', '1', '450']], fixR: 1, fixC: 0, fmt: 'CSV' };
}

const FMTS: readonly TableFmt[] = ['CSV', 'TSV', 'MD'];

/** Checks a stored table (`{ v, rows, fixR, fixC, fmt }`): unknown items dropped, ragged rows padded, limits applied. */
export function readTable(raw: unknown): RecRead<TableRec> {
  if (raw === undefined || raw === null) return { state: 'none' };
  if (!isObj(raw) || raw.v !== TABLE_REC_V || !Array.isArray(raw.rows)) return { state: 'locked' };
  const rows0 = raw.rows.filter(Array.isArray).slice(0, TABLE_MAX_ROWS)
    .map(r => (r as unknown[]).slice(0, TABLE_MAX_COLS).map(v => (isStr(v) ? v.slice(0, TABLE_CELL_LEN) : isNum(v) ? String(v) : '')));
  const cols = Math.max(1, ...rows0.map(r => r.length));
  const rows = rows0.length ? rows0.map(r => [...r, ...new Array<string>(cols - r.length).fill('')]) : [['']];
  const fix = (v: unknown, n: number): number => (isNum(v) && Number.isInteger(v) && v >= 0 ? Math.min(v, 2, n) : 0);
  return { state: 'ok', value: {
    rows,
    fixR: fix(raw.fixR, rows.length),
    fixC: fix(raw.fixC, cols),
    fmt: FMTS.includes(raw.fmt as TableFmt) ? raw.fmt as TableFmt : 'CSV',
  } };
}

export function tableRecord(t: TableRec): { v: number } & TableRec {
  return { v: TABLE_REC_V, rows: t.rows.map(r => [...r]), fixR: t.fixR, fixC: t.fixC, fmt: t.fmt };
}

/** Column name A…Z, AA… (prototype `colName`). */
export function colName(c: number): string {
  let n = c + 1, out = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    out = String.fromCharCode(65 + m) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** 書き出す形式の名前（`MD` は「Markdown」）. */
export const fmtName = (f: TableFmt): string => (f === 'MD' ? 'Markdown' : f);

/**
 * A cell that a spreadsheet app would read as a formula (`=` `+` `-` `@`, tab, CR at the start) gets a `'` in front, so
 * opening the CSV/TSV runs nothing (CSV injection, OWASP; レビュー 2026-12-04 #28). Plain numbers such as `-5` or `+3.5`
 * stay as they are. The table itself keeps what was typed; only the copy and the file change.
 */
export function safeCell(v: string): string {
  if (!/^[=+\-@\t\r]/.test(v)) return v;
  if (/^[-+]?\d+(\.\d+)?$/.test(v)) return v;
  return "'" + v;
}

/** How many cells get the `'` in this format (CSV and TSV only; TSV first turns tabs and line breaks into spaces). */
export function escapedCells(rows: readonly (readonly string[])[], fmt: TableFmt): number {
  if (fmt !== 'CSV' && fmt !== 'TSV') return 0;
  const cell = (v: string): string => (fmt === 'TSV' ? v.replace(/[\t\r\n]+/g, ' ') : v);
  return rows.reduce((n, r) => n + r.filter(v => safeCell(cell(v)) !== cell(v)).length, 0);
}
/**
 * Said with the copy / the file when cells got the `'` (review 2026-12-05 #28): a spreadsheet app shows it as it is (it is
 * not hidden as when typed), so a phone number 「+81 90-…」 or a list item 「- 牛乳」 reads 「'+81 90-…」 there.
 */
export const escapedNote = (n: number): string => '式に見える' + String(n) + '個のセルの先頭に「\'」を付けました';

/** The table as text (prototype `tbText`). CSV quotes cells with `"`, `,` or line breaks and joins rows with CRLF. */
export function tableText(rows: readonly (readonly string[])[], fmt: TableFmt): string {
  if (fmt === 'TSV') return rows.map(r => r.map(v => safeCell(v.replace(/[\t\r\n]+/g, ' '))).join('\t')).join('\n');
  if (fmt === 'CSV') return rows.map(r => r.map(c => { const v = safeCell(c); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',')).join('\r\n');
  const esc = (v: string): string => v.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
  const head = rows[0] ?? [];
  const body = rows.slice(1);
  return ['| ' + head.map(esc).join(' | ') + ' |', '|' + head.map(() => ' --- ').join('|') + '|']
    .concat(body.map(r => '| ' + r.map(esc).join(' | ') + ' |')).join('\n');
}

/** File of 「ファイルに保存」: name, type and body (CSV gets a BOM for spreadsheet apps, as in the prototype). */
export function tableFile(t: TableRec): { name: string; type: string; body: string } {
  const ext = { CSV: 'csv', TSV: 'tsv', MD: 'md' }[t.fmt];
  const mime = { CSV: 'text/csv', TSV: 'text/tab-separated-values', MD: 'text/markdown' }[t.fmt];
  return { name: 'table.' + ext, type: mime + ';charset=utf-8', body: (t.fmt === 'CSV' ? '\ufeff' : '') + tableText(t.rows, t.fmt) };
}

const copyRows = (t: TableRec): string[][] => t.rows.map(r => [...r]);

export function setCell(t: TableRec, r: number, c: number, v: string): TableRec {
  if (!t.rows[r] || c < 0 || c >= (t.rows[0]?.length ?? 0)) return t;
  const rows = copyRows(t);
  (rows[r] as string[])[c] = v.slice(0, TABLE_CELL_LEN);
  return { ...t, rows };
}

/** 行を追加: below the selected row, else at the end. Returns the table and the new selection. */
export function addRow(t: TableRec, sel: TableSel): { t: TableRec; sel: TableSel } {
  if (t.rows.length >= TABLE_MAX_ROWS) return { t, sel };
  const cols = t.rows[0]?.length ?? 1;
  const at = sel ? sel[0] + 1 : t.rows.length;
  const rows = copyRows(t);
  rows.splice(at, 0, new Array<string>(cols).fill(''));
  return { t: { ...t, rows }, sel: [at, sel ? sel[1] : 0] };
}

/** 列を追加: right of the selected column, else at the end. */
export function addCol(t: TableRec, sel: TableSel): { t: TableRec; sel: TableSel } {
  const cols = t.rows[0]?.length ?? 1;
  if (cols >= TABLE_MAX_COLS) return { t, sel };
  const at = sel ? sel[1] + 1 : cols;
  const rows = copyRows(t);
  for (const r of rows) r.splice(at, 0, '');
  return { t: { ...t, rows }, sel: [sel ? sel[0] : 0, at] };
}

/** 行を削除 (the selected row, else the last). Null for the last row left. */
export function delRow(t: TableRec, sel: TableSel): { t: TableRec; at: number } | null {
  if (t.rows.length <= 1) return null;
  const at = sel ? Math.min(sel[0], t.rows.length - 1) : t.rows.length - 1;
  const rows = copyRows(t);
  rows.splice(at, 1);
  return { t: { ...t, rows, fixR: Math.min(t.fixR, rows.length) }, at };
}

/** 列を削除 (the selected column, else the last). Null for the last column left. */
export function delCol(t: TableRec, sel: TableSel): { t: TableRec; at: number } | null {
  const cols = t.rows[0]?.length ?? 1;
  if (cols <= 1) return null;
  const at = sel ? Math.min(sel[1], cols - 1) : cols - 1;
  const rows = copyRows(t);
  for (const r of rows) r.splice(at, 1);
  return { t: { ...t, rows, fixC: Math.min(t.fixC, cols - 1) }, at };
}

/** 固定行・固定列: 0 → 1 → 2 → 0 (at most the number of rows / columns). */
export const cycFixR = (t: TableRec): TableRec => ({ ...t, fixR: (t.fixR + 1) % Math.min(3, t.rows.length + 1) });
export const cycFixC = (t: TableRec): TableRec => ({ ...t, fixC: (t.fixC + 1) % Math.min(3, (t.rows[0]?.length ?? 1) + 1) });
export const cycFmt = (t: TableRec): TableRec => ({ ...t, fmt: ({ CSV: 'TSV', TSV: 'MD', MD: 'CSV' } as const)[t.fmt] });

/**
 * Where a key moves the focus (prototype `tbMove`): Tab wraps to the next row, past the last row Tab / Enter add a row
 * (`grow`). Null: stay.
 */
export function moveTarget(t: TableRec, r: number, c: number, dr: number, dc: number, grow: boolean): { r: number; c: number; add: boolean } | null {
  const cols = t.rows[0]?.length ?? 1;
  let nr = r + dr, nc = c + dc;
  if (nc >= cols) { nc = 0; nr += 1; }
  if (nc < 0) { nc = cols - 1; nr -= 1; }
  if (nr < 0) return null;
  if (nr >= t.rows.length) return grow && t.rows.length < TABLE_MAX_ROWS ? { r: nr, c: nc, add: true } : null;
  return { r: nr, c: nc, add: false };
}

/** Cell classes and sticky offsets (prototype `tb.rows[].cells[]`). */
export function cellView(t: TableRec, r: number, c: number, sel: TableSel): { cls: string; top: string; left: string; al: string } {
  const fr = r < t.fixR, fc = c < t.fixC;
  return {
    cls: (fr ? 'fr ' : '') + (fc ? 'fc ' : '') + (c === t.fixC - 1 ? 'fx ' : '') + (sel && (sel[0] === r || sel[1] === c) ? 'on' : ''),
    top: fr ? String(r * 36) + 'px' : 'auto',
    left: fc ? String(c * 112) + 'px' : 'auto',
    al: colName(c) + String(r + 1),
  };
}
