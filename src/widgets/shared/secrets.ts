/**
 * 生成したパスワードの「指紋」（レビュー 2026-12-04 #27）. パスワード生成が作った文字列の指紋だけを Dashboard ごとのメモリに持ち、
 * クリップボード履歴の「今の内容を保存」で同じ文字を読んだら、保存する前に確かめる（「パスワードは覚えません」の約束を
 * 隣のウィジェット経由で破らない）。区画・書き出し・タブ間の同期には出ず、再読み込みで消える.
 *
 * - 指紋は文字列そのものを 2 つ目の場所に置かないためのもの。暗号学的なハッシュではない（同期で比べたいので FNV-1a を 2 本）。
 *   別の文字が同じ指紋になっても、確かめる画面が 1 回余分に出るだけ。
 * - 新しい順に `SECRET_MAX` 件まで（作り直した前の文字をコピーしてから貼ることがあるので、直前の 1 件だけにしない）。
 */
import type { Dashboard } from '../../app/store/store';

export const SECRET_MAX = 20;

const memo = new WeakMap<Dashboard, string[]>();

function fnv(s: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
const print = (s: string): string => fnv(s, 0x811c9dc5) + fnv(s, 0x9747b28c);

/** Remembers that `text` is a generated secret (only its fingerprint, in memory). */
export function rememberSecret(d: Dashboard, text: string): void {
  if (!text) return;
  const p = print(text);
  const list = (memo.get(d) ?? []).filter(x => x !== p);
  memo.set(d, [p, ...list].slice(0, SECRET_MAX));
}

/** Whether `text` (trimmed or not) is one of the remembered secrets. */
export function isSecret(d: Dashboard, text: string): boolean {
  const list = memo.get(d);
  if (!list?.length || !text) return false;
  return list.includes(print(text)) || list.includes(print(text.trim()));
}
