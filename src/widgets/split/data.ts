/**
 * 割り勘の記録 (区画 `w:split` の data): 最後の入力（合計金額・人数・端数の単位。実装ガイド 6章 `split`、プロトタイプ `split`）.
 * 端数の扱い（多めに集める／幹事が払う）はウィジェット設定 `mode`（cfg）なので記録に入れない.
 */
import type { WidgetDataDef } from '../../app/store/store';
import { isNum, isObj, isStr } from '../shared/guards';

export const SPLIT_UNIT_VALUES = [1, 10, 100, 1000] as const;
export type SplitUnit = (typeof SPLIT_UNIT_VALUES)[number];
/** 合計金額は入力欄の文字のまま（空なら「合計金額を入れてください」）. */
export type SplitData = { total: string; n: number; unit: SplitUnit };

/** 人数は1〜99（仕様書 10章）. */
export const SPLIT_N_MIN = 1;
export const SPLIT_N_MAX = 99;
/** Decided here (the design has no limit): the amount field keeps up to 12 characters (999,999,999,999 円). */
export const SPLIT_TOTAL_MAX = 12;

export function initialSplit(): SplitData {
  return { total: '12800', n: 4, unit: 100 };
}

export const isSplitUnit = (v: unknown): v is SplitUnit => SPLIT_UNIT_VALUES.includes(v as SplitUnit);
export const splitN = (v: unknown): number | null =>
  (isNum(v) && Number.isInteger(v) && v >= SPLIT_N_MIN && v <= SPLIT_N_MAX ? v : null);
/** An amount text as typed: '' or a non-negative number of at most 12 characters; anything else is null. */
export function amountText(v: unknown, max = SPLIT_TOTAL_MAX): string | null {
  if (!isStr(v) || v.length > max) return null;
  if (v === '') return v;
  return /^\d+(\.\d*)?$/.test(v) ? v : null;
}

/**
 * What the amount field stores for what was typed: the text itself when it is a plain amount; a number typed another way
 * (`1e4`) as its plain form; '' for anything that is not a non-negative number (the result then asks for an amount);
 * null when it is longer than the field keeps (nothing changes).
 */
export function amountInput(v: string, max = SPLIT_TOTAL_MAX): string | null {
  const t = amountText(v, Infinity);
  if (t !== null) return t.length > max ? null : t;
  const x = Number(v);
  if (v.trim() === '' || !Number.isFinite(x) || x < 0) return '';
  const plain = String(x);
  return amountText(plain, max);
}

export const splitData: WidgetDataDef<SplitData> = {
  version: 1,
  initial: () => initialSplit(),
  sanitize: raw => {
    if (!isObj(raw)) return null;
    const init = initialSplit();
    return {
      total: amountText(raw.total) ?? init.total,
      n: splitN(raw.n) ?? init.n,
      unit: isSplitUnit(raw.unit) ? raw.unit : init.unit,
    };
  },
};
