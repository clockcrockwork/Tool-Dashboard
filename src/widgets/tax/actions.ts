/** 税込・税抜の操作（部品とテストで同じもの）. */
import type { Dashboard } from '../../app/store/store';
import { copyResult } from '../shared/copy-result';
import { amountInput } from '../split/data';
import { rateIndex, type TaxData, type TaxDir } from './data';
import { taxRates, taxView } from './tax';

const cur = (d: Dashboard, id: string): TaxData => d.dataOf<TaxData>(id);
const put = (d: Dashboard, id: string, o: Partial<TaxData>): void => { d.setData<TaxData>(id, { ...cur(d, id), ...o }); };

/** The view of a placement from its record and settings. */
export function taxViewOf(d: Dashboard, id: string): ReturnType<typeof taxView> & { rates: number[] } {
  const s = cur(d, id);
  const rates = taxRates(d.cfgOf(id, 'rates'));
  return { ...taxView(s.v, s.dir, s.rate, rates, d.cfgOf(id, 'round')), rates };
}

/** 金額の入力. False when the text is longer than the field keeps (nothing changes). */
export function taxSetValue(d: Dashboard, id: string, text: string): boolean {
  const t = amountInput(text);
  if (t === null) return false;
  put(d, id, { v: t });
  return true;
}
export const taxSetDir = (d: Dashboard, id: string, dir: TaxDir): void => { put(d, id, { dir }); };
export function taxSetRate(d: Dashboard, id: string, i: number): void {
  const r = rateIndex(i);
  if (r !== null) put(d, id, { rate: r });
}

/** 結果をコピー. Nothing to copy without an amount; 「結果をコピーしました」 only after the clipboard took the text. */
export async function taxCopy(d: Dashboard, id: string): Promise<boolean> {
  const v = taxViewOf(d, id);
  if (!v.copy) return false;
  return copyResult(d, v.copy, '結果をコピーしました');
}
