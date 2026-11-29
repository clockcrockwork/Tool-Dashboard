/** 割り勘の操作（部品とテストで同じもの）. */
import type { Dashboard } from '../../app/store/store';
import { copyResult } from '../shared/copy-result';
import { amountInput, splitN, type SplitData, type SplitUnit } from './data';
import { splitMode, splitStep, splitView } from './split';

const cur = (d: Dashboard, id: string): SplitData => d.dataOf<SplitData>(id);
const put = (d: Dashboard, id: string, o: Partial<SplitData>): void => { d.setData<SplitData>(id, { ...cur(d, id), ...o }); };

/** 合計金額の入力. False when the text is longer than the field keeps (nothing changes). */
export function splitSetTotal(d: Dashboard, id: string, text: string): boolean {
  const t = amountInput(text);
  if (t === null) return false;
  put(d, id, { total: t });
  return true;
}
/** 人数を m 人増やす（減らす）. 1〜99 の外には出ない. */
export function splitBy(d: Dashboard, id: string, m: number): void {
  const n = cur(d, id).n;
  const nv = splitStep(n, m);
  if (nv !== n) put(d, id, { n: nv });
}
/** 人数の入力. 範囲外・整数でないものは受け付けない（false）. */
export function splitSetN(d: Dashboard, id: string, text: string): boolean {
  const nv = splitN(parseInt(text, 10));
  if (nv === null) return false;
  put(d, id, { n: nv });
  return true;
}
export const splitSetUnit = (d: Dashboard, id: string, unit: SplitUnit): void => { put(d, id, { unit }); };

/** 結果をコピー. Nothing to copy without an amount; 「結果をコピーしました」 only after the clipboard took the text. */
export async function splitCopy(d: Dashboard, id: string): Promise<boolean> {
  const s = cur(d, id);
  const v = splitView(s.total, s.n, s.unit, splitMode(d.cfgOf(id, 'mode')));
  if (!v.copy) return false;
  return copyResult(d, v.copy, '結果をコピーしました');
}
