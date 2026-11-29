/**
 * 税込・税抜の記録 (区画 `w:tax` の data): 最後の入力（金額・計算の向き・選んだ税率の位置。実装ガイド 6章 `tax`、プロトタイプ `tax`）.
 * 税率の一覧と丸め方はウィジェット設定（`rates`・`round`）. 選んだ税率は一覧の何番目か（一覧が短くなったら最後のものを使う）.
 */
import type { WidgetDataDef } from '../../app/store/store';
import { isNum, isObj } from '../shared/guards';
import { amountText } from '../split/data';

export type TaxDir = 'in' | 'ex';
export type TaxData = { v: string; dir: TaxDir; rate: number };

/** 税率は4つまで（仕様書 10章）. */
export const TAX_RATES_MAX = 4;

export function initialTax(): TaxData {
  return { v: '1980', dir: 'in', rate: 0 };
}

export const isTaxDir = (v: unknown): v is TaxDir => v === 'in' || v === 'ex';
export const rateIndex = (v: unknown): number | null =>
  (isNum(v) && Number.isInteger(v) && v >= 0 && v < TAX_RATES_MAX ? v : null);

export const taxData: WidgetDataDef<TaxData> = {
  version: 1,
  initial: () => initialTax(),
  sanitize: raw => {
    if (!isObj(raw)) return null;
    const init = initialTax();
    return {
      v: amountText(raw.v) ?? init.v,
      dir: isTaxDir(raw.dir) ? raw.dir : init.dir,
      rate: rateIndex(raw.rate) ?? init.rate,
    };
  },
};
