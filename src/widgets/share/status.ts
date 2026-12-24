/**
 * 受け渡しの一覧・送る・受け取る・知らせの帯（部品とテストで同じもの）. 登録の `run: 'watch'`（受信は時刻・イベントの監視、P4）。
 *
 * - 一覧は非同期の記録の保存先 `<配置ID>:items`（`shared/record.ts`。最大50件、新しいものが上）。記録が無ければ空（利用者の決定 2026-11-30。プロトタイプの見本の2行は入れない）。
 * - 送る: `transport.ts` の境界（アプリは `NET_TRANSPORT`: ペアリングした端末へ直接か中継で。docs/lgd/p4.md「P4g 受け渡し」）。
 *   届いた・預けたときだけ「…に送りました」。送れなければ一覧に「未送信」の行を残して理由を知らせる（テスト・Storybook の
 *   `PENDING_TRANSPORT` は「受け渡しの送信は準備中です…」）。
 * - 受け取る: 見張り（`runner.ts`）が `net/hub.ts` から受けて `deliver` で一覧に入れる。表示テスト（開発用のビルド）の「受信: …」も同じ入口
 *   （`shareTestDeliver`）。届いたものは未読（`seen: false`）、近くの端末からと「毎回確認」のときは確認待ち（`pending`）。
 * - 知らせの帯（`d.ui.rcv`、共通の `TopBars`）: 受け渡しが今見えていなければ、確認待ちか未読を帯で知らせる（仕様書 9章「届いたときの知らせ方」）。
 *   見えている間は帯を出さず、2.6秒見えていたら既読にする（部品の側）。帯の×は帯を隠すだけで既読にしない。
 * - 主な操作: 文はコピー（共通のコピーの入口）、URL は http/https だけ新しいタブで開く、画像は保存（ダウンロード）。
 * - 消す: 「元に戻す」はその行だけを戻す（あとで届いた・送った行は残す。review #3）。
 * - クリップボードから貼り付け: 共通の許可のお願い（`askPerm(…, 'clipboard')`、読むことが問い合わせ）。
 */
import type { Dashboard } from '../../app/store/store';
import type { NoticeBar } from '../../app/store/types';
import { copyText } from '../../app/store/copy';
import { askPerm } from '../../app/runtime/permission';
import { isShown } from '../../app/store/visibility';
import { showNotice } from '../../app/store/overlays';
import { asyncRecord } from '../shared/record';
import { tempState } from '../shared/temp-state';
import { clipDevice } from '../clip/device';
import type { ShareData } from './data';
import {
  IMG_IC, KIND_IC, KIND_WORD, SHARE_LOCKED, SHARE_MAX, SHARE_TEXT_LEN, UNSENT_TOAST, VIA_UNSENT, initialShare, kindOfInput, readShare,
  requestText, safeUrl, sendTargets, shareRecord, type ShareItem, type ShareKind, type ShareList,
} from './share';
import { shareTransport, type Incoming } from './transport';
import { shareNet } from './net/hub';

/** The share placement other widgets send to (受け渡しは1つだけ置ける、`multi: false`). */
export const SHARE_ID = 'share';
export const itemsKey = (id: string): string => id + ':items';

export const shareRec = asyncRecord<ShareList>({
  key: itemsKey,
  initial: () => initialShare(),
  read: readShare,
  write: shareRecord,
  lockedText: SHARE_LOCKED,
});

export const listOf = (d: Dashboard, id: string): readonly ShareItem[] => shareRec.peek(d, id).value.items;
const putList = (d: Dashboard, id: string, items: readonly ShareItem[]): void => {
  shareRec.set(d, id, { items: items.slice(0, SHARE_MAX) });
  refreshNotice(d, id);
};

/** 入力中の文字 (not saved). */
export const draft = tempState<string>(() => '');
export const toOf = (d: Dashboard, id: string): string => d.dataOf<ShareData>(id).to;
export function setTo(d: Dashboard, id: string, to: string): void {
  d.setData<ShareData>(id, { to });
}

export const SEND_FAILED = '送れませんでした。中継サーバーのURLと接続を確かめてください。一覧に「未送信」で残しました';
export const SEND_FULL = '中継サーバーの預かりがいっぱいか、大きすぎるため送れませんでした。一覧に「未送信」で残しました';

/** The chosen device left the list: nothing is sent, the input stays, and the person picks a target again. */
export const SHARE_PICK_AGAIN = '選んでいた送り先が一覧にありません。送り先を選び直してください';

let seq = 0;
const newId = (d: Dashboard): number => d.now() + (++seq % 1000) / 1000;

// ---------------------------------------------------------------- 送る

/**
 * Sends `kind`/`text`/`img` to the chosen target (prototype `shareSendTo`) through the transport; the row says how it went
 * (直接・中継・保管中, or 「未送信」 when it could not be sent).
 * False when there is no device to send to (the input is kept).
 */
export async function shareSend(d: Dashboard, id: string, kind: ShareKind, text: string, img?: string, name?: string): Promise<boolean> {
  const to = toOf(d, id);
  const targets = sendTargets(to, shareNet(d).peers, []);
  if (!targets.length) {
    if (to === 'all') d.toast('送り先の端末がありません（「端末をつなぐ」で追加）', 'warn');
    else d.toast(SHARE_PICK_AGAIN, 'warn', { label: '選び直す', fn: () => { d.openWidget(id); } });
    return false;
  }
  const ensure = shareRec.ensure(d, id);
  if (ensure.loading) await shareRec.ready(d, id);
  const r = await shareTransport().send(d, { kind, text, ...(img ? { img } : {}), ...(name ? { name } : {}) }, targets.map(x => x.id));
  const dev = targets.length === 1 ? targets[0]?.n ?? '' : String(targets.length) + '台';
  const it: ShareItem = {
    id: newId(d), dir: 'out', kind, text: text.slice(0, SHARE_TEXT_LEN), ...(img ? { img } : {}), ...(name ? { name } : {}),
    dev, via: r.ok ? r.via : VIA_UNSENT, t: d.now(), seen: true,
  };
  putList(d, id, [it, ...listOf(d, id)]);
  if (r.ok) {
    const one = targets.length === 1;
    const who = one ? (targets[0]?.n ?? '') + 'に' : String(targets.length - r.failed) + '台に';
    const held = !r.held ? '' : one ? '（相手が開いたら届きます）' : '（' + String(r.held) + '台は相手が開いたら届きます）';
    const failed = r.failed ? '。' + String(r.failed) + '台には送れませんでした' : '';
    d.toast(who + '送りました' + held + failed, failed ? 'warn' : 'ok');
  } else if (r.reason === 'pending') d.toast(UNSENT_TOAST, 'info');
  else if (r.reason === 'full') d.toast(SEND_FULL, 'warn');
  else d.toast(SEND_FAILED, 'warn');
  return true;
}

/** 送る (button / Enter): the input as a URL or a text; cleared once it is in the list. */
export async function sendDraft(d: Dashboard, id: string): Promise<void> {
  const v = draft.get(d, id).trim();
  if (!v) return;
  if (await shareSend(d, id, kindOfInput(v), v)) draft.set(d, id, '');
}

/** 「〜を別の端末へ送る」 from other widgets (クリップボード履歴・メモ…): to the last chosen target of the share widget. */
export function sendFromWidget(d: Dashboard, text: string): Promise<boolean> {
  const v = text.trim();
  if (!v) return Promise.resolve(false);
  return shareSend(d, SHARE_ID, kindOfInput(v), v);
}

/** Downscales an image to a long side of 480px (JPEG, prototype `readImg`). Null when it cannot be read. */
export async function shrinkImage(f: Blob): Promise<string | null> {
  try {
    const bm = await createImageBitmap(f);
    const sc = Math.min(1, 480 / Math.max(bm.width, bm.height));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(bm.width * sc));
    cv.height = Math.max(1, Math.round(bm.height * sc));
    cv.getContext('2d')?.drawImage(bm, 0, 0, cv.width, cv.height);
    bm.close();
    return cv.toDataURL('image/jpeg', 0.72);
  } catch { return null; }
}

/** 画像を選んで送る. */
export async function sendImage(d: Dashboard, id: string, f: File): Promise<void> {
  const url = await shrinkImage(f);
  if (!url) { d.toast('画像を読み込めませんでした', 'warn'); return; }
  await shareSend(d, id, 'img', '', url, f.name);
}

/** クリップボードから貼り付け (into the input; the shared permission request first). */
export function pasteInto(d: Dashboard, id: string): void {
  askPerm(d, id, 'clipboard', {
    request: async () => {
      let t: string;
      try { t = await clipDevice().read(); } catch { return false; }
      if (t) draft.set(d, id, t.slice(0, SHARE_TEXT_LEN));
      else d.toast('クリップボードを読み取れません', 'warn');
      return true;
    },
  });
}

// ---------------------------------------------------------------- 行の操作

function saveImg(d: Dashboard, it: ShareItem): void {
  if (!it.img) { d.toast('見本の画像のため保存できません', 'info'); return; }
  try {
    const a = document.createElement('a');
    a.href = it.img;
    a.download = 'shared-' + String(Math.round(it.t)) + '.jpg';
    a.click();
  } catch { d.toast('保存できませんでした', 'warn'); }
}

/** The main action of a row: コピー (text), 開く (http/https URL only), 保存 (image). */
export function itemAct(d: Dashboard, it: ShareItem): void {
  if (it.kind === 'url') {
    const u = safeUrl(it.text);
    if (!u) { d.toast('このURLは開けません', 'warn'); return; }
    try { window.open(u, '_blank', 'noopener'); } catch { /* blocked */ }
  } else if (it.kind === 'img') saveImg(d, it);
  else void copyText(d, it.text);
}

/** 一覧から消す: 「元に戻す」 puts back only this row (rows added since stay). */
export function removeItem(d: Dashboard, id: string, iid: number): void {
  const gone = listOf(d, id).find(x => x.id === iid);
  if (!gone) return;
  putList(d, id, listOf(d, id).filter(x => x.id !== iid));
  d.toast('一覧から消しました', 'info', {
    label: '元に戻す',
    fn: () => {
      const now = listOf(d, id);
      if (now.some(x => x.id === gone.id)) return;
      putList(d, id, [...now, gone].sort((a, b) => b.t - a.t));
    },
  });
}

export function accept(d: Dashboard, id: string, iid: number): void {
  putList(d, id, listOf(d, id).map(x => (x.id === iid ? { ...x, pending: false, seen: false } : x)));
}
export function decline(d: Dashboard, id: string, iid: number): void {
  putList(d, id, listOf(d, id).filter(x => x.id !== iid));
  d.toast('受け取りを断りました', 'info');
}

/** 既読にする (shown for 2.6 s, or acted on from the bar). */
export function markSeen(d: Dashboard, id: string): void {
  const items = listOf(d, id);
  if (!items.some(x => x.dir === 'in' && !x.pending && !x.seen)) return;
  putList(d, id, items.map(x => (x.dir === 'in' && !x.pending ? { ...x, seen: true } : x)));
}

// ---------------------------------------------------------------- 受け取る（P4）と知らせの帯

/** A delivered item (prototype `shareDeliver`): unread; asks first for nearby devices and when 「毎回確認」. */
export async function deliver(d: Dashboard, id: string, x: Incoming): Promise<void> {
  const slot = shareRec.ensure(d, id);
  if (slot.loading) await shareRec.ready(d, id);
  // 近くの端末（毎回確認）は P4g では無い（表示テストの「受信: 近くの端末」だけ）.
  const ask = x.via === 'LocalSend' || !shareNet(d).conf.recvAuto;
  const it: ShareItem = { ...x, id: newId(d), dir: 'in', t: d.now(), seen: false, ...(ask ? { pending: true } : {}) };
  d.ui.rcvHide = 0;
  putList(d, id, [it, ...listOf(d, id)]);
}

/** 表示テスト「受信: 文・URL・画像・近くの端末」 (prototype `testRecv*`; development builds only, 実装ガイド 付録). */
export const TEST_DELIVERIES: Readonly<Record<'text' | 'url' | 'img' | 'near', Incoming>> = {
  text: { kind: 'text', text: '駅前の店、19時に予約しました', dev: 'iPhone', via: '直接' },
  url: { kind: 'url', text: 'https://example.com/articles/view-transitions', dev: '仕事用PC', via: '中継' },
  img: { kind: 'img', text: '', name: 'IMG_2048.jpg', dev: 'iPhone', via: '直接' },
  near: { kind: 'img', text: '', name: 'スクリーンショット.png', dev: 'Galaxy Tab', via: 'LocalSend' },
};
export function shareTestDeliver(d: Dashboard, which: keyof typeof TEST_DELIVERIES): void {
  if (!import.meta.env.DEV) return;
  d.ui.panel = 'none';
  void deliver(d, SHARE_ID, TEST_DELIVERIES[which]);
}

/** 「受け渡しを開く」: to its board (ringed) if placed, else temporary use. */
export function openShare(d: Dashboard, id: string): void {
  d.openWidget(id);
}

/**
 * The top bar for the share widget (prototype `rcv`): a request to confirm first, else unread items. None while the widget is
 * shown (and none when there is nothing). The bar's time is the newest item's, so × hides it until something newer arrives.
 */
export function noticeOf(d: Dashboard, id: string): NoticeBar | null {
  if (isShown(d, id)) return null;
  const items = listOf(d, id);
  const reqs = items.filter(x => x.pending);
  const r0 = reqs[0];
  if (r0) {
    return { d: KIND_IC.text, text: reqs.length > 1 ? String(reqs.length) + '件の受け取り確認があります' : requestText(r0), al: '確認', act: () => { openShare(d, id); }, t: r0.t };
  }
  const unread = items.filter(x => x.dir === 'in' && !x.seen && !x.pending);
  const u0 = unread[0];
  if (!u0) return null;
  const one = unread.length === 1;
  return {
    d: u0.kind === 'img' ? IMG_IC : u0.kind === 'url' ? KIND_IC.url : KIND_IC.text,
    text: one ? u0.dev + 'から' + KIND_WORD[u0.kind] + (u0.kind === 'img' ? '' : '：' + (u0.text.split('\n')[0] ?? '').slice(0, 40)) : String(unread.length) + '件届きました',
    al: one ? (u0.kind === 'url' ? '開く' : u0.kind === 'img' ? '見る' : 'コピー') : '受け渡しを開く',
    act: () => {
      if (one && u0.kind !== 'img') { itemAct(d, u0); markSeen(d, id); d.ui.rcvHide = d.now(); }
      else { markSeen(d, id); d.ui.rcvHide = d.now(); openShare(d, id); }
    },
    t: u0.t,
  };
}

/** Puts the bar for the share widget up (or takes it down). Other bars (none yet) are not touched unless this one is up. */
export function refreshNotice(d: Dashboard, id: string): void {
  showNotice(d, noticeOf(d, id));
}
