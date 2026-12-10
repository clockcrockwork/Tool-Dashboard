/**
 * 税込・税抜の計算 (prototype `rates`, `rnd`, `tIn` / `tEx` / `tTax`, `tx` in `renderVals()`; 仕様書 10章「税込・税抜」). 純粋な関数.
 *
 * - 税抜 → 税込: 消費税 = 税抜 × 税率 ÷ 100 を丸め、税込 = 税抜 + 消費税。
 * - 税込 → 税抜: 消費税 = 税込 × 税率 ÷ (100 + 税率) を丸め、税抜 = 税込 − 消費税。
 * - 丸め方は設定「1円未満」（切り捨て・四捨五入・切り上げ）。割り算の誤差で 1 円ずれないよう 1e-9 を足してから丸める（プロトタイプのとおり）。
 * - 入力していない側を大きく出す（1行目）.
 */
import { yen } from '../split/split';
import { TAX_RATES_MAX, type TaxDir } from './data';

export type TaxRound = '切り捨て' | '四捨五入' | '切り上げ';
const ROUND: Readonly<Record<TaxRound, (x: number) => number>> = { '切り捨て': Math.floor, '四捨五入': Math.round, '切り上げ': Math.ceil };
const roundOf = (v: unknown): ((x: number) => number) => ROUND[v as TaxRound] ?? Math.floor;

/** The rates of the band, from the setting 「税率（%、カンマ区切り）」: 0 以上 100 未満, up to 4; 10 when none is usable. */
export function taxRates(setting: unknown): number[] {
  const rates = (typeof setting === 'string' || typeof setting === 'number' ? String(setting) : '10').split(/[,、\s]+/).map(x => parseFloat(x)).filter(x => Number.isFinite(x) && x >= 0 && x < 100).slice(0, TAX_RATES_MAX);
  return rates.length ? rates : [10];
}

export type TaxResult = Readonly<{ tIn: number; tEx: number; tTax: number }>;

/** Tax-in, tax-out and tax of an amount (NaN for all three while the field is empty). */
export function taxCalc(v: string, dir: TaxDir, rate: number, round: unknown): TaxResult {
  const x = Math.max(0, Number(v) || 0);
  if (v === '' || !Number.isFinite(x)) return { tIn: NaN, tEx: NaN, tTax: NaN };
  const rnd = roundOf(round);
  if (dir === 'ex') {
    const tTax = rnd(x * rate / 100 + 1e-9);
    return { tIn: x + tTax, tEx: x, tTax };
  }
  const tTax = rnd(x * rate / (100 + rate) + 1e-9);
  return { tIn: x, tEx: x - tTax, tTax };
}

export const TAX_DIRS: readonly (readonly [TaxDir, string])[] = [['ex', '税抜 → 税込'], ['in', '税込 → 税抜']];

export type TaxView = Readonly<{ rate: number; inLabel: string; l1: string; v1: string; l2: string; v2: string; v3: string; copy: string }>;

/** Everything the widget shows (the chosen rate falls back to the last one when the list got shorter). */
export function taxView(v: string, dir: TaxDir, rateIdx: number, rates: readonly number[], round: unknown): TaxView {
  const rate = rates[Math.min(rateIdx, rates.length - 1)] ?? 10;
  const { tIn, tEx, tTax } = taxCalc(v, dir, rate, round);
  const ex = dir === 'ex';
  return {
    rate,
    inLabel: ex ? '税抜の金額' : '税込の金額',
    l1: ex ? '税込' : '税抜', v1: yen(ex ? tIn : tEx) + ' 円',
    l2: ex ? '税抜' : '税込', v2: yen(ex ? tEx : tIn) + ' 円',
    v3: yen(tTax) + ' 円（' + String(rate) + '%）',
    copy: Number.isFinite(tIn) ? '税込' + yen(tIn) + '円（税抜' + yen(tEx) + '円＋消費税' + yen(tTax) + '円、' + String(rate) + '%）' : '',
  };
}
