/**
 * 電卓の計算 (prototype `calc(k)` and the `keys` / `keyAria` of `renderVals()`). 純粋な関数で、部品とテストで同じものを使う.
 * 式は「前の数・演算子・今の数」の3つで持ち、演算子を続けて押すと前の式を先に計算する（優先順位なし。プロトタイプのとおり）。
 * 表示は10桁の精度に丸め、11文字を超えたら指数表記（`toExponential(4)`）。0で割る・桁あふれは 0 を出す.
 */

export type CalcOp = '÷' | '×' | '−' | '+';
export type CalcState = Readonly<{ cur: string; prev: number | null; op: CalcOp | null; fresh: boolean }>;

export const CALC_INIT: CalcState = { cur: '0', prev: null, op: null, fresh: true };
/** Digits typed into one number (prototype: 11 characters). */
export const CALC_DIGITS = 11;

export const CALC_KEYS = ['C', '±', '%', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', '.', '='] as const;
export type CalcKey = (typeof CALC_KEYS)[number];
const OPS: readonly string[] = ['÷', '×', '−', '+'];
const isOp = (k: string): k is CalcOp => OPS.includes(k);

/** Names read out (prototype `keyAria`); digits read as themselves. */
const KEY_ARIA: Readonly<Record<string, string>> = {
  'C': 'クリア', '±': '符号反転', '%': 'パーセント', '÷': '割る', '×': '掛ける', '−': '引く', '+': '足す', '=': 'イコール', '.': '小数点',
};
export const keyAria = (k: CalcKey): string => KEY_ARIA[k] ?? k;
/** Classes of a key (`op` for operators, `eq` for =, `k2` makes 0 two columns wide). */
export const keyClass = (k: CalcKey): string => (k === '=' ? 'eq' : isOp(k) ? 'op' : '') + (k === '0' ? ' k2' : '');

/** The shown number (prototype `fmt`). */
export function calcFmt(v: number): string {
  if (!Number.isFinite(v)) return '0';
  let s = String(parseFloat(v.toPrecision(10)));
  if (s.length > CALC_DIGITS) s = v.toExponential(4);
  return s;
}

function apply(a: number, op: CalcOp, b: number): number {
  if (op === '+') return a + b;
  if (op === '−') return a - b;
  if (op === '×') return a * b;
  return b === 0 ? NaN : a / b;
}

/** The state after pressing one key (prototype `calc(k)`). */
export function calcPress(s: CalcState, k: CalcKey): CalcState {
  const num = parseFloat(s.cur);
  if (/^[0-9]$/.test(k)) {
    const cur = s.fresh || s.cur === '0' ? k : s.cur.length < CALC_DIGITS ? s.cur + k : s.cur;
    return { ...s, cur, fresh: false };
  }
  if (k === '.') {
    if (s.fresh) return { ...s, cur: '0.', fresh: false };
    return s.cur.includes('.') ? s : { ...s, cur: s.cur + '.' };
  }
  if (k === 'C') return CALC_INIT;
  if (k === '±') return { ...s, cur: calcFmt(-num) };
  if (k === '%') return { ...s, cur: calcFmt(num / 100) };
  if (k === '=') {
    if (s.op && s.prev !== null) return { cur: calcFmt(apply(s.prev, s.op, num)), prev: null, op: null, fresh: true };
    return { ...s, fresh: true };
  }
  if (!isOp(k)) return s;
  // An operator: a pending expression is worked out first (only when a new number was typed since).
  const cur = s.op && s.prev !== null && !s.fresh ? calcFmt(apply(s.prev, s.op, num)) : s.cur;
  return { cur, prev: parseFloat(cur), op: k, fresh: true };
}

/** Presses keys in turn (tests and stories). */
export const calcKeys = (keys: readonly CalcKey[], s: CalcState = CALC_INIT): CalcState => keys.reduce(calcPress, s);
