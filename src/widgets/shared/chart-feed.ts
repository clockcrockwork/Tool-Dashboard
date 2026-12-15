/**
 * グラフの取り先（P4a、docs/lgd/p4.md「P4a データ表示の入れ方」）. 設定「データ」（`fd`）で 見本・手入力・表 を選び、
 * 表示部品が受け取る点の並び（`Reading<Point[]>`）を作る。見本は表示部品の側で今までの値を出す（`mode: 'sample'`）。
 *
 * - 手入力: 設定「値」（`vals`）を `parseManual` で読む。読めない項目があれば `err`（グラフは描かない。番号は設定の欄の下に出る）。
 * - 表: 設定「表」（`tbl`、空なら最初の表）の記録の入れ物を読むだけ（書かない）。表を変えると、同じ入れ物なのですぐ変わる。
 *   入れ物は表示中に作る（その表がまだ開かれていなければ、ここで1度だけ読む）。
 * - 値は保存しない（設定に入るのは取り先・値・表・列だけ）。
 */
import { computed, watch, type ComputedRef } from 'vue';
import type { Dashboard } from '../../app/store/store';
import { kindOf } from '../../app/registry/instances';
import { tableRec } from '../table/status';
import type { Point, Reading } from './feed';
import { colIndex, parseManual, tablePoints } from './series';

export const FD_SAMPLE = '見本';
export const FD_MANUAL = '手入力';
export const FD_TABLE = '表';

export type ChartData = Readonly<{ mode: 'sample' }> | Readonly<{ mode: 'feed'; r: Reading<Point[]> }>;

/** The table placement a chart reads: its 「表」 when that is a table, else the first table (in board order). */
export function tableFor(d: Dashboard, id: string): string | null {
  const want = d.cfgOf(id, 'tbl');
  const all = d.g.order.filter(x => kindOf(x) === 'table');
  if (typeof want === 'string' && want && all.includes(want)) return want;
  return all[0] ?? null;
}

/** 手入力の読み取り. */
export function manualReading(text: string): Reading<Point[]> {
  const r = parseManual(text);
  if (r.bad.length) return { state: 'err', note: '値を読めません（' + r.bad.map(n => String(n) + 'つ目').join('・') + '）' };
  return { state: 'ok', value: r.points };
}

/** 表の読み取り（入れ物の今の値から）. */
export function tableReading(d: Dashboard, tbl: string | null, colName: string): Reading<Point[]> {
  if (!tbl) return { state: 'err', note: '表のウィジェットがありません' };
  const col = colIndex(colName);
  if (col === null) return { state: 'err', note: '値の列を A〜ZZ で選んでください' };
  const slot = tableRec.peek(d, tbl);
  if (slot.loading) return { state: 'load' };
  if (slot.locked) return { state: 'err', note: '表の記録を読めません' };
  const r = tablePoints(slot.value.rows, slot.value.fixR, col);
  return { state: 'ok', value: r.points, ...(r.skipped ? { note: '数でないセルを' + String(r.skipped) + '個飛ばしました' } : {}) };
}

/** 配置 `id` のグラフの値（設定の変化・表の変化に追従する）. */
export function useChartData(d: Dashboard, id: string): ComputedRef<ChartData> {
  const fd = computed(() => d.cfgOf(id, 'fd'));
  const tbl = computed(() => (fd.value === FD_TABLE ? tableFor(d, id) : null));
  // The table's record is read once when first needed (the same slot the table widget uses; nothing is written).
  watch(tbl, (t) => { if (t) tableRec.ensure(d, t); }, { immediate: true });
  return computed<ChartData>(() => {
    if (fd.value === FD_MANUAL) return { mode: 'feed', r: manualReading(String(d.cfgOf(id, 'vals') ?? '')) };
    if (fd.value === FD_TABLE) return { mode: 'feed', r: tableReading(d, tbl.value, String(d.cfgOf(id, 'col') ?? 'B')) };
    return { mode: 'sample' };
  });
}
