/**
 * クリップボード履歴の操作（部品とテストで同じもの）. 受動（登録の `run: 'none'`）で、実行状態は持たない。
 *
 * - 「今の内容を保存」は共通の許可のお願い（`askPerm(d, id, 'clipboard', …)`、`src/app/runtime/permission.ts`）から読む。
 *   まだ許可していなければ共通の枠がカードを出し、ブラウザに問い合わせるのは「クリップボードを使う」「もう一度」を押したときだけ。
 *   問い合わせは読むことそのもの（`request`）。読めなかったら断られたカード（直し方と「もう一度」）。空なら「クリップボードが空です」。
 * - 「保存しました」は保存先が受け取ってから言う（`d.saveNow`）。受け取れなかったら、一覧には置いたまま「まだ保存できていません」と
 *   言い、ファイルに保存できる導線を出す（次の変更のときにもう一度書く）。レビュー 2026-12-04 #27.
 * - パスワード生成で作った文字（`../shared/secrets.ts` の指紋で分かる）は、保存する前に確かめる（「パスワードは覚えません」）.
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
import { isSecret } from '../shared/secrets';

export function clipsOf(d: Dashboard, id: string): ClipData {
  return d.dataOf<ClipData>(id);
}

export const CLIP_SECRET: Readonly<{ title: string; msg: string; ok: string }> = {
  title: 'パスワードのようです',
  msg: 'パスワード生成で作った文字です。履歴に保存すると、この端末に残り、書き出したファイルにも入ります。',
  ok: '保存する',
};

/** Puts the text at the top and says whether the store took it. */
function save(d: Dashboard, id: string, t: string): void {
  const r = addClip(clipsOf(d, id).items, t);
  if (!r) { d.toast('クリップボードが空です', 'warn'); return; }
  d.setData<ClipData>(id, { items: r.items });
  const undo = { label: '元に戻す', fn: () => { d.setData<ClipData>(id, { items: undoAddClip(clipsOf(d, id).items, r.added, r.dropped) }); } };
  if (d.saveNow(id)) d.toast('保存しました', 'ok', undo);
  else d.toast('一覧に置きましたが、容量がいっぱいでまだ保存できていません', 'warn', { label: 'ファイルに保存', fn: () => { void d.exportFile(); } });
}

/** Reads the clipboard and saves it (the browser asks here). False when it could not be read (shown as refused). */
async function readAndSave(d: Dashboard, id: string): Promise<boolean> {
  let t: string;
  try { t = await clipDevice().read(); } catch { return false; }
  if (t && isSecret(d, t)) {
    d.confirm({ title: CLIP_SECRET.title, msg: CLIP_SECRET.msg, two: true, okLabel: CLIP_SECRET.ok, onOk: () => { save(d, id, t); } });
    return true;
  }
  save(d, id, t);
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
