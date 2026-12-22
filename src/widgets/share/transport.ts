/**
 * 受け渡しの送信の境界（仕様書 9章）. 受け渡し・クリップボード履歴・メモなどの「送る」はここを通る。
 *
 * - `PENDING_TRANSPORT`（テスト・Storybook の既定）: **何も送らず** `{ ok: false, reason: 'pending' }`。部品は一覧に「未送信」の行を
 *   残し、送れたとは言わない（開発フロー 4章「見本・模擬は実際の送信の成功に見せない」）。
 * - `NET_TRANSPORT`（P4g、アプリが `main.ts` で入れる）: ペアリングした端末へ、直接か中継で送る（`net/hub.ts`）。
 * - 受け取りは担当のタブが中継につないで受ける（受け渡しの見張り `runner.ts` → `net/hub.ts`）。ここは送るだけ。
 * - 鍵は保存も書き出しもしない（`net/store.ts`）。
 */
import type { Dashboard } from '../../app/store/store';
import type { ShareItem } from './share';
import { netSend, type NetSent } from './net/hub';

export type Incoming = Omit<ShareItem, 'id' | 'dir' | 't' | 'seen' | 'pending'>;
/**
 * `via`: how it went (直接・中継・保管中). `held`: devices that get it when they open (the relay keeps it). `failed`: devices
 * it did not reach. `full`: the relay could not keep it (its limits).
 */
export type SendResult = Readonly<{ ok: true; via: string; held: number; failed: number }> | Readonly<{ ok: false; reason: 'pending' | 'failed' | 'full' }>;
export type OutItem = Readonly<{ kind: ShareItem['kind']; text: string; img?: string; name?: string }>;

export type ShareTransport = Readonly<{
  name: string;
  /** Sends to the paired devices `to` (their IDs). */
  send: (d: Dashboard, item: OutItem, to: readonly string[]) => Promise<SendResult>;
}>;

export const PENDING_TRANSPORT: ShareTransport = {
  name: 'pending',
  send: () => Promise.resolve({ ok: false, reason: 'pending' }),
};

/** What the row says after sending (one word for all the devices): 保管中 when every one is held, 中継 when any went through the relay. */
export function resultOf(r: NetSent): SendResult {
  const sent = r.direct + r.relay + r.held;
  if (!sent) return { ok: false, reason: r.full ? 'full' : 'failed' };
  const via = r.held === sent ? '保管中' : r.relay || r.held ? '中継' : '直接';
  return { ok: true, via, held: r.held, failed: r.fail + r.full };
}

export const NET_TRANSPORT: ShareTransport = {
  name: 'net',
  send: async (d, item, to) => resultOf(await netSend(d, item, to)),
};

let transport: ShareTransport = PENDING_TRANSPORT;
export const shareTransport = (): ShareTransport => transport;
export function setShareTransport(t: ShareTransport): void { transport = t; }
export function resetShareTransport(): void { transport = PENDING_TRANSPORT; }
