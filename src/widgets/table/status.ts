/**
 * 表の記録の読み書きと操作（部品とテストで同じもの）. 受動（登録の `run: 'none'`）。
 *
 * - 記録は非同期の記録の保存先の `<配置ID>:table`（`shared/record.ts`）。読み込みは部品が開いたときに1度だけ。
 * - 選んでいるセル（プロトタイプ `tsel`）は保存しない一時状態（`shared/temp-state.ts`）。
 * - 行・列の削除の「元に戻す」は、消した行（列）だけを元の位置に戻す（あとの編集は残す。review #3）。プロトタイプは表ごと戻す。
 * - コピーは共通のコピーの入口（`copyText`。書けたことを確かめてから「CSVでコピーしました」）。
 */
import type { Dashboard } from '../../app/store/store';
import { copyText } from '../../app/store/copy';
import { asyncRecord } from '../shared/record';
import { tempState } from '../shared/temp-state';
import {
  TABLE_LOCKED, addCol, escapedCells, escapedNote, addRow, colName, cycFixC, cycFixR, cycFmt, delCol, delRow, fmtName, initialTable, readTable, setCell,
  tableFile, tableRecord, tableText, type TableRec, type TableSel,
} from './table';

export const tableKey = (id: string): string => id + ':table';

export const tableRec = asyncRecord<TableRec>({
  key: tableKey,
  initial: () => initialTable(),
  read: readTable,
  write: tableRecord,
  lockedText: TABLE_LOCKED,
});

const selState = tempState<TableSel>(() => null);

export const tableOf = (d: Dashboard, id: string): TableRec => tableRec.peek(d, id).value;
export const selOf = (d: Dashboard, id: string): TableSel => selState.get(d, id);
export function select(d: Dashboard, id: string, sel: TableSel): void {
  const cur = selState.get(d, id);
  if (cur?.[0] === sel?.[0] && cur?.[1] === sel?.[1]) return;
  selState.set(d, id, sel);
}

const put = (d: Dashboard, id: string, t: TableRec): void => { tableRec.set(d, id, t); };

export function editCell(d: Dashboard, id: string, r: number, c: number, v: string): void {
  put(d, id, setCell(tableOf(d, id), r, c, v));
}

/** 行を追加 / 列を追加. Returns the cell to focus. */
export function tableAddRow(d: Dashboard, id: string): TableSel {
  const r = addRow(tableOf(d, id), selOf(d, id));
  put(d, id, r.t);
  select(d, id, r.sel);
  return r.sel;
}
export function tableAddCol(d: Dashboard, id: string): TableSel {
  const r = addCol(tableOf(d, id), selOf(d, id));
  put(d, id, r.t);
  select(d, id, r.sel);
  return r.sel;
}

export function tableDelRow(d: Dashboard, id: string): void {
  const before = tableOf(d, id);
  const r = delRow(before, selOf(d, id));
  if (!r) { d.toast('最後の1行は消せません', 'info'); return; }
  const gone = [...(before.rows[r.at] ?? [])];
  put(d, id, r.t);
  select(d, id, null);
  d.toast(String(r.at + 1) + '行目を削除しました', 'info', {
    label: '元に戻す',
    // Only the deleted row comes back (fitted to the columns now); edits made since stay.
    fn: () => {
      const t = tableOf(d, id);
      const cols = t.rows[0]?.length ?? 1;
      const row = Array.from({ length: cols }, (_v, i) => gone[i] ?? '');
      const rows = t.rows.map(x => [...x]);
      rows.splice(Math.min(r.at, rows.length), 0, row);
      put(d, id, { ...t, rows });
    },
  });
}

export function tableDelCol(d: Dashboard, id: string): void {
  const before = tableOf(d, id);
  const r = delCol(before, selOf(d, id));
  if (!r) { d.toast('最後の1列は消せません', 'info'); return; }
  const gone = before.rows.map(x => x[r.at] ?? '');
  put(d, id, r.t);
  select(d, id, null);
  d.toast(colName(r.at) + '列を削除しました', 'info', {
    label: '元に戻す',
    fn: () => {
      const t = tableOf(d, id);
      const rows = t.rows.map((x, i) => {
        const y = [...x];
        y.splice(Math.min(r.at, y.length), 0, gone[i] ?? '');
        return y;
      });
      put(d, id, { ...t, rows });
    },
  });
}

export const tableCycFixR = (d: Dashboard, id: string): void => { put(d, id, cycFixR(tableOf(d, id))); };
export const tableCycFixC = (d: Dashboard, id: string): void => { put(d, id, cycFixC(tableOf(d, id))); };
export const tableCycFmt = (d: Dashboard, id: string): void => { put(d, id, cycFmt(tableOf(d, id))); };

/** 「CSVでコピー」: through the one copy entry (success only once the clipboard took it). */
export function tableCopy(d: Dashboard, id: string): Promise<boolean> {
  const t = tableOf(d, id);
  const n = escapedCells(t.rows, t.fmt);
  return copyText(d, tableText(t.rows, t.fmt), fmtName(t.fmt) + 'でコピーしました' + (n ? '。' + escapedNote(n) : ''));
}

/** 「CSVのファイルに保存」: a download (the prototype gives no success toast; neither do we). */
export function tableSave(d: Dashboard, id: string): void {
  const t = tableOf(d, id);
  const f = tableFile(t);
  try {
    const url = URL.createObjectURL(new Blob([f.body], { type: f.type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = f.name;
    a.click();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* gone */ } }, 2000);
    // No success toast (as the prototype), but the 「'」 is said (review 2026-12-05 #28).
    const n = escapedCells(t.rows, t.fmt);
    if (n) d.toast(fmtName(t.fmt) + 'のファイルでは、' + escapedNote(n), 'info');
  } catch {
    d.toast('保存できませんでした', 'warn');
  }
}
