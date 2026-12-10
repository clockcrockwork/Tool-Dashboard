/**
 * サイコロの計算 (prototype `dice`, `diceLabel`, `rollDice` in `renderVals()` / `xVals()`). 面の数は設定 `sides`（6・10・20）。
 * 乱数は `crypto.getRandomValues`（開発フロー 4章「時刻・乱数」: プロトタイプの `Math.random()` は使わない）。偏りが出ないよう、
 * 面の数で割り切れない端の値は引き直す。出目は保存しない（status.ts）。
 */

/** 設定 `sides` の選択肢（登録の `f`）. */
export const DICE_SIDES = [6, 10, 20] as const;
/** 起動したときの出目（プロトタイプ `D()` の `dice: 4`）. */
export const DICE_FIRST = 4;

/** 32-bit random words; replaced in tests. */
export type RandomWords = (n: number) => Uint32Array;

export const CRYPTO_WORDS: RandomWords = (n) => {
  const a = new Uint32Array(n);
  crypto.getRandomValues(a);
  return a;
};

/** The setting as a number of faces (6 for anything else). */
export function sidesOf(v: unknown): number {
  const n = Number(v);
  return (DICE_SIDES as readonly number[]).includes(n) ? n : 6;
}

/** 1…`sides`, uniform: words at or above the largest multiple of `sides` are drawn again. */
export function rollDie(sides: number, words: RandomWords = CRYPTO_WORDS): number {
  const n = Math.max(1, Math.floor(sides));
  const lim = Math.floor(0x1_0000_0000 / n) * n;
  for (let i = 0; i < 64; i++) {
    const x = words(1)[0] ?? 0;
    if (x < lim) return 1 + (x % n);
  }
  return 1;
}

/** What the face shows: the last roll (never above the faces now, prototype `Math.min(s.dice, sides)`) and `d6`. */
export function diceView(value: number, sides: number): { n: number; label: string } {
  return { n: Math.max(1, Math.min(value, sides)), label: 'd' + String(sides) };
}
