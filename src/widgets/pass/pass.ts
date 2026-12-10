/**
 * パスワード生成 (prototype `gen(len, num, sym)`, `pwRegen` in `renderVals()`). 純粋な関数（乱数は引数で渡せる）.
 *
 * - 文字は見分けにくいもの（l・O・I・0・1）を除いた英字、数字にすると 2〜9、記号にすると `!@#$%&*?-_` を足す（プロトタイプのとおり）。
 * - 乱数は暗号学的な乱数 `crypto.getRandomValues` だけを使う。プロトタイプは使えないときに `Math.random` に落ちるが、本実装は落とさない
 *   （使えない環境では作らない）。32ビットの乱数を文字数で割った余りで選ぶとき、余りが偏る端の値は引き直す（棄却法）。
 *   引き直しは 1 文字あたり 10⁻⁸ 程度しか起きないので、同じ乱数ならプロトタイプと同じ文字列になる.
 * - 数字・記号をオンにしたら、それぞれ必ず 1 文字以上入る（英字も必ず入る）。足りない文字列は丸ごと引き直す（棄却法なので、
 *   条件を満たす文字列の中で偏らない。8 文字・数字と記号オンでも 2 回に 1 回は通る）。レビュー 2026-12-04 #27.
 * - 生成した文字列は保存しない・書き出さない・覚えない（実装ガイド 6章、仕様書 6章「パスワードは覚えません」）.
 */

export const PW_LETTERS = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
export const PW_DIGITS = '23456789';
export const PW_SYMBOLS = '!@#$%&*?-_';
export const PW_LEN_MIN = 8;
export const PW_LEN_MAX = 32;

export type PwOpts = Readonly<{ len: number; num: boolean; sym: boolean }>;
export const PW_INIT_OPTS: PwOpts = { len: 16, num: true, sym: false };

/** Fills `n` random 32-bit words. */
export type RandomWords = (n: number) => Uint32Array;

/** `crypto.getRandomValues`; throws when the environment has none (no fallback to Math.random). */
export const cryptoWords: RandomWords = n => {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') throw new Error('NO_CRYPTO_RANDOM');
  return c.getRandomValues(new Uint32Array(n));
};

export function pwCharset(num: boolean, sym: boolean): string {
  return PW_LETTERS + (num ? PW_DIGITS : '') + (sym ? PW_SYMBOLS : '');
}

export const pwLen = (v: number): number => Math.min(PW_LEN_MAX, Math.max(PW_LEN_MIN, Math.round(Number.isFinite(v) ? v : PW_INIT_OPTS.len)));

/** Draws one string of `len` characters, each without bias from `cs`. */
function draw(cs: string, len: number, rand: RandomWords): string {
  const n = cs.length;
  /** Words at or above this would make the low characters more likely (2³² is not a multiple of n). */
  const limit = 2 ** 32 - (2 ** 32 % n);
  const a = rand(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    let x = a[i] ?? 0;
    while (x >= limit) x = rand(1)[0] ?? 0;
    out += cs[x % n] ?? '';
  }
  return out;
}

/** Whether `pw` has a character of every chosen kind (letters always). */
export function pwHasKinds(pw: string, num: boolean, sym: boolean): boolean {
  const has = (set: string): boolean => [...pw].some(c => set.includes(c));
  return has(PW_LETTERS) && (!num || has(PW_DIGITS)) && (!sym || has(PW_SYMBOLS));
}

/** Draws at most this many strings; real random words pass within a few (a stuck source makes nothing). */
const PW_TRIES = 200;

/**
 * A password of `len` characters (8–32) with every chosen kind in it. Every character is drawn without bias from the chosen
 * set, and a string that misses a kind is drawn again whole, so the result is uniform over the strings that have every kind.
 */
export function genPassword(o: PwOpts, rand: RandomWords = cryptoWords): string {
  const cs = pwCharset(o.num, o.sym);
  const len = pwLen(o.len);
  for (let i = 0; i < PW_TRIES; i++) {
    const pw = draw(cs, len, rand);
    if (pwHasKinds(pw, o.num, o.sym)) return pw;
  }
  throw new Error('NO_PASSWORD');
}

export const PW_COPIED = 'パスワードをコピー';
