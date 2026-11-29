/**
 * クリップボード履歴の操作（部品とテストで同じもの）. 受動（登録の `run: 'none'`）で、実行状態は持たない。
 *
 * - 「今の内容を保存」は共通の許可のお願い（`askPerm(d, id, 'clipboard', …)`、`src/app/runtime/permission.ts`）から読む。
 *   まだ許可していなければ共通の枠がカードを出し、ブラウザに問い合わせるのは「クリップボードを使う」「もう一度」を押したときだけ。
 *   問い合わせは読むことそのもの（`request`）。読めなかったら断られたカード（直し方と「もう一度」）。空なら「クリップボードが空です」。
 * - 行を押したらその文字を書く。書けたことを確かめてから「コピーしました」と言う（開発フロー 5章「結果を正しく言う」）。
 * - 「別の端末へ送る」は受け渡し（P2d の後半）が入るまで「受け渡しは準備中です」と知らせ、送ったことにしない（review #9）。
 */
import type { Dashboard } from '../../app/store/store';
import { askPerm, setPermAsk, type AskOpts } from '../../app/runtime/permission';
import { CLIP_ASK, addClip, undoAddClip } from './clip';
import { clipDevice } from './device';
import type { ClipData } from './data';
import { COPY_FAILED } from '../shared/copy-result';

export function clipsOf(d: Dashboard, id: string): ClipData {
  return d.dataOf<ClipData>(id);
}

/** Reads the clipboard and saves it (the browser asks here). False when it could not be read (shown as refused). */
async function readAndSave(d: Dashboard, id: string): Promise<boolean> {
  let t: string;
  try { t = await clipDevice().read(); } catch { return false; }
  const r = addClip(clipsOf(d, id).items, t);
  if (!r) { d.toast('クリップボードが空です', 'warn'); return true; }
  d.setData<ClipData>(id, { items: r.items });
  d.toast('保存しました', 'ok', {
    label: '元に戻す',
    fn: () => { d.setData<ClipData>(id, { items: undoAddClip(clipsOf(d, id).items, r.added, r.dropped) }); },
  });
  return true;
}

const clipAsk = (d: Dashboard, id: string): AskOpts => ({ copy: CLIP_ASK, request: () => readAndSave(d, id) });

/** 「今の内容を保存」 (prototype `clipAdd`). */
export function clipAdd(d: Dashboard, id: string): void {
  askPerm(d, id, 'clipboard', clipAsk(d, id));
}

/** A row: writes its text; 「コピーしました」 only after the clipboard took it. */
export async function clipCopy(d: Dashboard, text: string): Promise<boolean> {
  try {
    await clipDevice().write(text);
  } catch {
    d.toast(COPY_FAILED, 'warn');
    return false;
  }
  d.toast('コピーしました', 'ok');
  return true;
}

/** 「〜を別の端末へ送る」: 受け渡しはまだ無いので送らない（成功扱いにしない）. */
export function clipSend(d: Dashboard): void {
  d.toast('受け渡しは準備中です', 'info');
}

/** Stories and tests: show the request (`ask`) or the refusal (`no`) as is. */
export function setClipAsk(d: Dashboard, id: string, st: 'ask' | 'no' | null): void {
  setPermAsk(d, id, 'clipboard', st, clipAsk(d, id));
}
