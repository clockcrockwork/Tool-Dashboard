/**
 * クリップボード履歴の操作（部品とテストで同じもの）. 受動（登録の `run: 'none'`）で、実行状態は持たない。
 *
 * - 「今の内容を保存」は共通の許可のお願い（`askPerm(d, id, 'clipboard', …)`、`src/app/runtime/permission.ts`）から読む。
 *   まだ許可していなければ共通の枠がカードを出し、ブラウザに問い合わせるのは「クリップボードを使う」「もう一度」を押したときだけ。
 *   問い合わせは読むことそのもの（`request`）。読めなかったら断られたカード（直し方と「もう一度」）。空なら「クリップボードが空です」。
 * - 行を押したらその文字を書く。書けたことを確かめてから「コピーしました」と言う（開発フロー 5章「結果を正しく言う」）。
 * - 「別の端末へ送る」は受け渡し（`share/status.ts` の `sendFromWidget`）へ。送受信は P4 なので、受け渡しの一覧に「未送信」で残し、
 *   送ったことにしない（review #9）。
 */
import type { Dashboard } from '../../app/store/store';
import { askPerm, setPermAsk, type AskOpts } from '../../app/runtime/permission';
import { CLIP_ASK, addClip, undoAddClip } from './clip';
import { clipDevice } from './device';
import type { ClipData } from './data';
import { copyText } from '../../app/store/copy';
import { sendFromWidget } from '../share/status';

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

/** A row: writes its text through the one copy entry (`copyText`); 「コピーしました」 only after the clipboard took it. */
export function clipCopy(d: Dashboard, text: string): Promise<boolean> {
  return copyText(d, text);
}

/** 「〜を別の端末へ送る」 (prototype `shareSendTo`): to 受け渡し's last target. Not sent in P2 (「未送信」, no success). */
export function clipSend(d: Dashboard, text: string): Promise<boolean> {
  return sendFromWidget(d, text);
}

/** Stories and tests: show the request (`ask`) or the refusal (`no`) as is. */
export function setClipAsk(d: Dashboard, id: string, st: 'ask' | 'no' | null): void {
  setPermAsk(d, id, 'clipboard', st, clipAsk(d, id));
}
