/**
 * 受け渡し (share) の計算. Prototype: Main.dc.html `share` (D()), `shareSendTo()`, `shareDeliver()`, `shareItems`・`shareReqs`・`rcv`・
 * `shareTargets` in `renderVals()`; 仕様書 9章.
 *
 * 一覧（送ったものと届いたもの、最大50件、画像は長辺480pxに縮小したもの。実装ガイド 6章 `share`）は大きくなるので非同期の記録の保存先
 * （IndexedDB、`<配置ID>:items`）に置く。最後に選んだ送り先は区画の記録（`data.ts`）。鍵は保存しない（送受信は P4）。
 */
import { isBool, isNum, isObj, isStr } from '../shared/guards';
import type { RecRead } from '../shared/record';

export type ShareKind = 'text' | 'url' | 'img';
export type ShareItem = Readonly<{
  id: number;
  dir: 'in' | 'out';
  kind: ShareKind;
  text: string;
  /** Downscaled image (data URL, long side 480px). */
  img?: string;
  name?: string;
  /** The other device (送り先・送り元の名前、「2台」). */
  dev: string;
  /** 運び方: 直接・中継・保管中・LocalSend, or 未送信 (P2: sending is not built yet). */
  via: string;
  t: number;
  seen: boolean;
  /** 確認が要る受信（近くの端末、「毎回確認」）. */
  pending?: boolean;
}>;
export type ShareList = { items: ShareItem[] };

export const SHARE_REC_V = 1;
export const SHARE_MAX = 50;
export const SHARE_TEXT_LEN = 4000;
/** A downscaled 480px JPEG is well below this. */
export const SHARE_IMG_LEN = 2_000_000;
export const SHARE_LOCKED = '保存された受け渡しの一覧を読めません。上書きせずに残しています';
/** P2: no transport (P4). Shown in the row (「iPhoneへ・たった今・未送信」). */
export const VIA_UNSENT = '未送信';
export const UNSENT_TOAST = '受け渡しの送信は準備中です。一覧に「未送信」で残しました';

/**
 * 最初の一覧は**空**（利用者の決定 2026-11-30。プロトタイプ `D()` の `share` には見本の2行があるが、本物の履歴に見えるので入れない）。
 * 空のときは「送ったものと届いたものがここに並びます」（プロトタイプの空の表示）。
 */
export function initialShare(): ShareList {
  return { items: [] };
}

/** プロトタイプ `D()` の `share` の見本の2行（今から18分前・52分前）. ストーリー・ギャラリー・テストの見本だけに使う. */
export function sampleShare(now: number): ShareList {
  return { items: [
    { id: 2, dir: 'in', kind: 'url', text: 'https://example.com/recipe/curry', dev: 'iPhone', via: '直接', t: now - 18 * 60000, seen: true },
    { id: 1, dir: 'out', kind: 'text', text: '駅の北口で待ってます', dev: 'iPhone', via: '直接', t: now - 52 * 60000, seen: true },
  ] };
}

/** 未読（届いて、確認待ちでなく、まだ見ていない行）の数 (prototype `un`). */
export function unreadCount(items: readonly ShareItem[]): number {
  return items.filter(x => x.dir === 'in' && !x.seen && !x.pending).length;
}

const KINDS: readonly ShareKind[] = ['text', 'url', 'img'];

function pickItem(x: unknown): ShareItem | null {
  if (!isObj(x) || !isNum(x.id) || !isNum(x.t) || !KINDS.includes(x.kind as ShareKind) || (x.dir !== 'in' && x.dir !== 'out')) return null;
  const img = isStr(x.img) && /^data:image\/(?:jpeg|png|webp);base64,/.test(x.img) && x.img.length <= SHARE_IMG_LEN ? x.img : undefined;
  return {
    id: x.id, dir: x.dir, kind: x.kind as ShareKind, t: x.t,
    text: isStr(x.text) ? x.text.slice(0, SHARE_TEXT_LEN) : '',
    ...(img ? { img } : {}),
    ...(isStr(x.name) && x.name ? { name: x.name.slice(0, 120) } : {}),
    dev: isStr(x.dev) ? x.dev.slice(0, 40) : '',
    via: isStr(x.via) ? x.via.slice(0, 20) : '',
    seen: isBool(x.seen) ? x.seen : true,
    ...(x.pending === true ? { pending: true } : {}),
  };
}

/** Checks a stored list: unknown items dropped, bad rows and duplicate IDs removed, at most 50 (newest first). */
export function readShare(raw: unknown): RecRead<ShareList> {
  if (raw === undefined || raw === null) return { state: 'none' };
  if (!isObj(raw) || raw.v !== SHARE_REC_V || !Array.isArray(raw.items)) return { state: 'locked' };
  const seen = new Set<number>();
  const items: ShareItem[] = [];
  for (const x of raw.items) {
    const it = pickItem(x);
    if (!it || seen.has(it.id)) continue;
    seen.add(it.id);
    items.push(it);
    if (items.length >= SHARE_MAX) break;
  }
  return { state: 'ok', value: { items } };
}

export function shareRecord(l: ShareList): { v: number } & ShareList {
  return { v: SHARE_REC_V, items: l.items.map(x => ({ ...x })) };
}

/** URLs are http / https only (実装ガイド「URLは http/https 以外を開きません」). */
export function safeUrl(s: string): string | null {
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch { return null; }
}
/** What the input is: a single http(s) URL, else text. */
export const kindOfInput = (v: string): ShareKind => (/^https?:\/\/\S+$/.test(v) ? 'url' : 'text');

export const KIND_IC: Readonly<Record<'text' | 'url', string>> = {
  text: 'M5 6h14M5 10h14M5 14h9',
  url: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
};
export const IMG_IC = 'M4 5h16v14H4zM4 15l4.5-4.5 4 4 2.5-2.5 5 5';
export const SEND_IC = 'M21 3L10 14M21 3l-7 18-4-7-7-4z';
export const KIND_WORD: Readonly<Record<ShareKind, string>> = { text: '文', url: 'URL', img: '画像' };

export function agoText(now: number, ts: number): string {
  const m = Math.round((now - ts) / 60000);
  return m < 1 ? 'たった今' : m < 60 ? String(m) + '分前' : m < 1440 ? String(Math.round(m / 60)) + '時間前' : String(Math.round(m / 1440)) + '日前';
}

/** The title of a row: the first line of a text, the host and path of a URL, the name of an image. */
export function titleOf(it: ShareItem): string {
  let title = it.text;
  if (it.kind === 'url') {
    try { const u = new URL(it.text); title = u.hostname + (u.pathname.length > 1 ? u.pathname : ''); } catch { title = it.text; }
  }
  if (it.kind === 'img') title = it.name ?? '画像';
  return title.split('\n')[0] ?? '';
}

/** A row of the list (prototype `shareItems`). */
export function rowView(it: ShareItem, now: number): { cls: string; isImg: boolean; thumb: string; d: string; title: string; meta: string; al: string; ad: string } {
  return {
    cls: it.dir === 'in' && !it.seen ? 'new' : '',
    isImg: it.kind === 'img',
    thumb: it.img ? 'center / cover no-repeat url(' + it.img + ')' : 'linear-gradient(135deg, var(--c1), var(--c2))',
    d: it.dir === 'in' ? (it.kind === 'url' ? KIND_IC.url : KIND_IC.text) : SEND_IC,
    title: titleOf(it),
    meta: (it.dir === 'in' ? it.dev + 'から' : it.dev + 'へ') + '・' + agoText(now, it.t) + '・' + it.via,
    al: it.kind === 'url' ? '開く' : it.kind === 'img' ? '保存' : 'コピー',
    ad: it.kind === 'url' ? 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6' : it.kind === 'img' ? 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14' : 'M9 9h10v10H9zM5 15V5h10',
  };
}

export type Device = Readonly<{ id: string; n: string; on: boolean }>;
export type Nearby = Readonly<{ id: string; n: string; tag: string }>;

/** 送り先 (prototype `shareTargets`): 自分の端末すべて, the paired devices (connection dot), then the nearby ones (LocalSend only when shown). */
export function targetsView(to: string, devices: readonly Device[], nearby: readonly Nearby[], lsOn: boolean): { id: string; n: string; dot: boolean; dcls: string; on: boolean }[] {
  return [
    { id: 'all', n: '自分の端末すべて', dot: false, dcls: '', on: to === 'all' },
    ...devices.map(x => ({ id: x.id, n: x.n, dot: true, dcls: x.on ? 'on' : '', on: to === x.id })),
    ...nearby.filter(x => lsOn || x.tag !== 'LocalSend').map(x => ({ id: x.id, n: x.n, dot: true, dcls: 'on', on: to === x.id })),
  ];
}

/**
 * Who a send goes to (prototype `shareSendTo`): all paired devices only when 「自分の端末すべて」 was chosen, else the chosen
 * one. A chosen device that is no longer listed gives none (the prototype falls back to all): the send must never reach
 * more devices than the person chose (レビュー 2026-12-04 #28). The caller keeps the input and asks for a target again.
 */
export function sendTargets(to: string, devices: readonly Device[], nearby: readonly Nearby[]): { n: string; on: boolean; near: boolean; tag: string }[] {
  if (to === 'all') return devices.map(x => ({ n: x.n, on: x.on, near: false, tag: '' }));
  const one = [...devices.map(x => ({ n: x.n, on: x.on, near: false, tag: '', id: x.id })), ...nearby.map(x => ({ n: x.n, on: true, near: true, tag: x.tag, id: x.id }))].find(x => x.id === to);
  return one ? [one] : [];
}

/** The text of the receive card / bar for a request (「Galaxy Tab（LocalSend）が画像を送ろうとしています」). */
export function requestText(it: ShareItem, nearby: readonly Nearby[]): string {
  const nb = nearby.find(x => x.n === it.dev);
  return it.dev + (nb ? '（' + nb.tag + '）' : '') + 'が' + KIND_WORD[it.kind] + 'を送ろうとしています';
}

/** Input height: one line 44px, +20px a line, at most 96px (prototype `shareH`). */
export const inputHeight = (v: string): number => Math.min(96, 44 + Math.max(0, v.split('\n').length - 1) * 20);
