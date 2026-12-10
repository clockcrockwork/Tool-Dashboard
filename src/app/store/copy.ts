/**
 * コピーの入口（1つだけ）. 受け取りの帯の「コピー」（`overlays.ts`）、ウィジェットの「コピー」（割り勘・税込・税抜・パスワード生成・
 * カラーピッカー・クリップボード履歴の行）はすべてここを通す。
 *
 * 書き出しのコピー（`sheets.ts` の `exportCopy`）と同じ考え方で、**クリップボードが書けたことを確かめてから**成功を知らせる
 * （開発フロー 5章「結果を正しく言う」）。クリップボードが無い・断られたときは「コピーできませんでした」の警告を出し、成功とは言わない.
 */
import type { Dashboard } from './store';

export const COPY_FAILED = 'コピーできませんでした';
export const COPY_DONE = 'コピーしました';

/** Writes `text` to the clipboard. False when there is no clipboard here or writing was refused (never throws). */
export async function writeClipboard(text: string): Promise<boolean> {
  try {
    const c = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!c || typeof c.writeText !== 'function') return false;
    await c.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Writes `text`; the toast `done` only after the write succeeded, else the warning 「コピーできませんでした」. */
export async function copyText(d: Dashboard, text: string, done: string = COPY_DONE): Promise<boolean> {
  if (await writeClipboard(text)) { d.toast(done, 'ok'); return true; }
  d.toast(COPY_FAILED, 'warn');
  return false;
}
