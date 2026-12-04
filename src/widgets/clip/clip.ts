/**
 * クリップボード履歴の計算 (prototype `clips`, `clipAdd`, `copy` in `renderVals()` / `xVals()`).
 */
import type { AskCopy } from '../../app/runtime/permission';
import { CLIP_MAX, clipText, type ClipItem } from './data';

export type ClipRow = { id: number; t: string; aria: string; sendAl: string };

export function clipRows(items: readonly ClipItem[]): ClipRow[] {
  return items.map(x => ({ id: x.id, t: x.t, aria: x.t + ' をコピー', sendAl: x.t + ' を別の端末へ送る' }));
}

/**
 * 「今の内容を保存」: the text goes first; the list keeps the newest 20 (仕様書 3章). Returns the added row and the rows that
 * fell out (for 「元に戻す」). Empty text adds nothing (null).
 */
export function addClip(items: readonly ClipItem[], text: string): { items: ClipItem[]; added: ClipItem; dropped: ClipItem[] } | null {
  if (!text) return null;
  const id = items.reduce((m, x) => Math.max(m, x.id), 0) + 1;
  const added = { id, t: clipText(text) };
  const all = [added, ...items];
  return { items: all.slice(0, CLIP_MAX), added, dropped: all.slice(CLIP_MAX) };
}

/**
 * 「元に戻す」 of an add: removes only the added row (rows saved or changed since stay) and puts back, at the end, the rows
 * that fell out because of it while there is room.
 */
export function undoAddClip(items: readonly ClipItem[], added: ClipItem, dropped: readonly ClipItem[]): ClipItem[] {
  const out = items.filter(x => x.id !== added.id);
  for (const x of dropped) if (out.length < CLIP_MAX && !out.some(y => y.id === x.id)) out.push(x);
  return out;
}

/**
 * クリップボードの許可のお願いの文（仕様書 4章「許可のお願い」）. プロトタイプの履歴は問い合わせの前の説明を持たない（直接読む）ので、
 * 見出しと断られたときの文は共通の既定（`PERMS.clipboard`）を使い、理由だけをこの種類の文にした。
 */
export const CLIP_ASK: AskCopy = {
  text: '「今の内容を保存」を押したときだけ、コピーしている文字を読んで一覧に残します。端末の外には送りません。',
};
