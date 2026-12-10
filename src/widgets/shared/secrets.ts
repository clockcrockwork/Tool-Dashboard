/**
 * 生成したパスワードの「指紋」（レビュー 2026-12-04 #27、2026-12-05 #27）. パスワード生成が作った文字列の指紋と長さだけを
 * Dashboard ごとのメモリに持ち、クリップボード履歴の「今の内容を保存」で同じ文字を読んだら、保存する前に確かめる（「パスワードは
 * 覚えません」の約束を隣のウィジェット経由で破らない）。区画・書き出し・タブ間の同期には出ず、再読み込みで消える.
 *
 * これは押し間違いを減らす確認で、守りの境界ではない。
 * - 見つけるもの: 同じタブで作った文字そのもの（前後の空白・改行は無視）と、ほかの文字と一緒にコピーしたもの
 *   （「ID: foo / PW: <作った文字>」。`SUBSTR_MIN` 文字以上のものを、同じ長さの部分ごとに比べる）。
 * - 防げないもの（限界として明記する）: ほかのタブで作った文字、再読み込みの前に作った文字、作った文字を一部でも書き換えた
 *   もの、`SCAN_MAX` 文字より長い内容の中に紛れたもの。
 * - 指紋をタブ間で共有しない（2026-12-05 の判断）。指紋は塩のない速いハッシュ（FNV-1a を 2 本、64 ビット）で、8 文字ほどの
 *   パスワードなら総当たりで元の文字に戻せる。つまりパスワードとほぼ同じ価値がある。今は、作ったタブのメモリ（作った文字そのものも
 *   あった場所）にしか置いていない。共有すると、それを持つ場所が増える。一方で、共有しても再読み込みの穴は残るので、確認は
 *   完全にならない。ハッシュにしたから安全、とはしない。保存や書き出しにも決して入れない。
 * - 別の文字が同じ指紋になっても、確かめる画面が 1 回余分に出るだけ。
 * - 新しい順に `SECRET_MAX` 件まで（作り直した前の文字をコピーしてから貼ることがあるので、直前の 1 件だけにしない）。
 */
import type { Dashboard } from '../../app/store/store';

export const SECRET_MAX = 20;
/** Shorter remembered strings are matched only as the whole text (a short part of other text matches too easily). */
export const SUBSTR_MIN = 8;
/** Longer text is only compared as a whole (the parts are not scanned). */
export const SCAN_MAX = 20_000;

type Print = Readonly<{ p: string; len: number }>;
const memo = new WeakMap<Dashboard, Print[]>();

function fnv(s: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
const print = (s: string): string => fnv(s, 0x811c9dc5) + fnv(s, 0x9747b28c);

/** Remembers that `text` is a generated secret (only its fingerprint and length, in memory). */
export function rememberSecret(d: Dashboard, text: string): void {
  if (!text) return;
  const p = print(text);
  const list = (memo.get(d) ?? []).filter(x => x.p !== p);
  memo.set(d, [{ p, len: text.length }, ...list].slice(0, SECRET_MAX));
}

/** Whether `text` (trimmed or not) is one of the remembered secrets, or holds one of at least `SUBSTR_MIN` characters. */
export function isSecret(d: Dashboard, text: string): boolean {
  const list = memo.get(d);
  if (!list?.length || !text) return false;
  const prints = new Set(list.map(x => x.p));
  if (prints.has(print(text)) || prints.has(print(text.trim()))) return true;
  if (text.length > SCAN_MAX) return false;
  const lens = new Set(list.filter(x => x.len >= SUBSTR_MIN && x.len < text.length).map(x => x.len));
  for (const len of lens) {
    for (let i = 0; i + len <= text.length; i++) if (prints.has(print(text.slice(i, i + len)))) return true;
  }
  return false;
}
