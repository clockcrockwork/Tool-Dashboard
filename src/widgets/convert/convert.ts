/**
 * 単位換算 (prototype `cv`, `cvNum`, `cvRes`, `cvOut` in `renderVals()`). 純粋な関数.
 * 種類ごとに2つの単位（長さ km↔mi、重さ kg↔lb、温度 °C↔°F、データ GB↔MB）。入れ替えると向きが逆になる。
 * 答えは有効数字6桁（`toPrecision(6)` の後ろの 0 を落とす）。数でない入力は「–」.
 */

export type CvCat = 'len' | 'wt' | 'temp' | 'data';
export const CV_CATS: readonly (readonly [CvCat, string])[] = [['len', '長さ'], ['wt', '重さ'], ['temp', '温度'], ['data', 'データ']];
export const isCvCat = (v: unknown): v is CvCat => CV_CATS.some(([k]) => k === v);

type Pair = readonly [from: string, to: string, fwd: (v: number) => number, back: (v: number) => number];
const PAIRS: Readonly<Record<CvCat, Pair>> = {
  len: ['km', 'mi', v => v * 0.621371, v => v / 0.621371],
  wt: ['kg', 'lb', v => v * 2.20462, v => v / 2.20462],
  temp: ['°C', '°F', v => v * 9 / 5 + 32, v => (v - 32) * 5 / 9],
  data: ['GB', 'MB', v => v * 1024, v => v / 1024],
};

/** 一時状態: 種類・入力・入れ替え（保存しない。プロトタイプでも `cvCat` `cvIn` `cvRev` は `PK()` に無い）. */
export type CvState = Readonly<{ cat: CvCat; input: string; rev: boolean }>;
export const CV_INIT: CvState = { cat: 'len', input: '10', rev: false };
/** Decided here: the field keeps up to 24 characters. */
export const CV_INPUT_MAX = 24;

export type CvView = Readonly<{ from: string; to: string; out: string }>;

export function convertView(s: CvState): CvView {
  const [a, b, fwd, back] = PAIRS[s.cat];
  const x = parseFloat(s.input);
  const r = Number.isNaN(x) ? NaN : s.rev ? back(x) : fwd(x);
  return { from: s.rev ? b : a, to: s.rev ? a : b, out: Number.isNaN(r) ? '–' : String(parseFloat(r.toPrecision(6))) };
}

/** Choosing a category starts from its first unit again (prototype `setCvCat`). */
export const cvSetCat = (s: CvState, cat: CvCat): CvState => ({ ...s, cat, rev: false });
export const cvSetInput = (s: CvState, input: string): CvState => ({ ...s, input: input.slice(0, CV_INPUT_MAX) });
export const cvSwap = (s: CvState): CvState => ({ ...s, rev: !s.rev });
