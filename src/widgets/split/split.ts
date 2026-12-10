/**
 * 割り勘の計算 (prototype `spS`, `spEach`, `spNote`, `spCopy` in `renderVals()`; 仕様書 10章「割り勘」). 純粋な関数.
 *
 * - 「多めに集める」: 1人あたりを端数の単位で切り上げ、余る額を出す（「3人で12,900円・100円多く集まります」の形。仕様書の例は 2026-11-30 に直した）。
 * - 「幹事が払う」: 1人あたりを単位で切り捨て、幹事が足りない分を払う（「幹事は4,400円（200円多く払う）」）。
 * - 合計は小数を切り捨てた0以上の整数。コピーは「合計12,800円／3人：1人4,200円、幹事4,400円」の形.
 */
import type { SplitUnit } from './data';

export type SplitMode = '多めに集める' | '幹事が払う';
export const splitMode = (v: unknown): SplitMode => (v === '幹事が払う' ? v : '多めに集める');

/** Yen as shown (prototype `yen`): rounded, with commas; '—' when not a number. */
export const yen = (n: number): string => (Number.isFinite(n) ? Math.round(n).toLocaleString('ja-JP') : '—');

/** 端数の単位の帯 (1・10・100・1000円). */
export const SPLIT_UNITS: readonly (readonly [SplitUnit, string])[] = [[1, '1円'], [10, '10円'], [100, '100円'], [1000, '1000円']];

export const SPLIT_EMPTY = '合計金額を入れてください';

export type SplitView = Readonly<{ each: string; note: string; copy: string }>;

export function splitView(totalText: string, n: number, unit: number, mode: SplitMode): SplitView {
  const total = Math.max(0, Math.floor(Number(totalText) || 0));
  const u = unit || 1;
  if (!(total > 0) || !(n > 0)) return { each: '—', note: SPLIT_EMPTY, copy: '' };
  const head = '合計' + yen(total) + '円／' + String(n) + '人：1人';
  if (mode === '幹事が払う') {
    const each = Math.floor(total / n / u) * u;
    const host = total - each * (n - 1);
    return {
      each: yen(each),
      note: host === each ? String(n) + '人でちょうど' + yen(total) + '円' : '幹事は' + yen(host) + '円（' + yen(host - each) + '円多く払う）',
      copy: head + yen(each) + '円' + (host === each ? '' : '、幹事' + yen(host) + '円'),
    };
  }
  const each = Math.ceil(total / n / u) * u;
  const over = each * n - total;
  return {
    each: yen(each),
    note: over ? String(n) + '人で' + yen(each * n) + '円・' + yen(over) + '円多く集まります' : String(n) + '人でちょうど' + yen(total) + '円',
    copy: head + yen(each) + '円',
  };
}

/** The number of people after a step (stepper −/＋, PageUp/PageDown by 10), kept within 1…99. */
export const splitStep = (n: number, m: number): number => Math.min(99, Math.max(1, n + m));
