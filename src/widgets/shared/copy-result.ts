/**
 * ウィジェットの「コピー」（割り勘・税込・税抜・パスワード生成・カラーピッカー）. 書き出しのコピー（`src/app/store/sheets.ts` の
 * `exportCopy`）と同じ考え方で、クリップボードが書けたことを確かめてから成功を知らせる（開発フロー 5章「結果を正しく言う」）。
 * クリップボードが無い・断られたときは警告を出し、成功とは言わない.
 */
import type { Dashboard } from '../../app/store/store';

export const COPY_FAILED = 'コピーできませんでした';

/** Writes `text` to the clipboard; the toast `done` only after the write succeeded. */
export async function copyResult(d: Dashboard, text: string, done: string): Promise<boolean> {
  const c = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  const fail = (): false => { d.toast(COPY_FAILED, 'warn'); return false; };
  if (!c || typeof c.writeText !== 'function') return fail();
  try { await c.writeText(text); } catch { return fail(); }
  d.toast(done, 'ok');
  return true;
}
