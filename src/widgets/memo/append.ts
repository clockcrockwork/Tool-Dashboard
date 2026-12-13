/**
 * 「メモに送る」（翻訳の訳文・AIチャットの応答。プロトタイプ `trToMemo`・`mg.memo`）: メモの末尾に空行を1つあけて足す.
 * 足す先は `id` のメモ（ボードにメモが2つ以上あるときは、押したボタンのところで選ぶ。P3e、`choosePlacement`）。「元に戻す」は
 * この操作で足した文だけを外し、あとの編集は残す（review #3。足した文がもう末尾に無ければ何もしない）。
 */
import type { Dashboard } from '../../app/store/store';
import { MEMO_MAX, type MemoData } from './data';

/** The kind ID of メモ (its first placement). */
export const MEMO_ID = 'memo';

/** The memo text with `text` added at the end (null when it would not fit). */
export function appended(memo: string, text: string): { next: string; added: string } | null {
  const base = memo.replace(/\s*$/, '');
  const added = (base ? '\n\n' : '') + text;
  const next = base + added;
  return next.length > MEMO_MAX ? null : { next, added };
}

/** Takes the addition back when it is still at the end of the memo. */
export function unappended(memo: string, added: string): string | null {
  return added && memo.endsWith(added) ? memo.slice(0, memo.length - added.length) : null;
}

export function appendToMemo(d: Dashboard, text: string, id: string = MEMO_ID): boolean {
  const v = text.trim();
  if (!v) return false;
  const cur = d.dataOf<MemoData>(id);
  const r = appended(cur.text, v);
  const name = d.nameOf(id);
  if (!r) { d.toast(name + 'がいっぱいで追加できません', 'warn'); return false; }
  d.setData<MemoData>(id, { ...cur, text: r.next });
  d.toast(name + 'の末尾に追加しました', 'ok', {
    label: '元に戻す',
    fn: () => {
      const now = d.dataOf<MemoData>(id);
      const back = unappended(now.text, r.added);
      if (back !== null) d.setData<MemoData>(id, { ...now, text: back });
    },
  });
  return true;
}
