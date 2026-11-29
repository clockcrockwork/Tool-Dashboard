/**
 * 受け渡しの送受信の境界（P4: 中継サーバー・WebRTC・LocalSend、仕様書 9章）. P2 には運ぶ仕組みが無い。
 *
 * - 送る（`send`）: P2 の `PENDING_TRANSPORT` は**何も送らず** `{ ok: false, reason: 'pending' }` を返す。部品は一覧に「未送信」の行を
 *   残し、「受け渡しの送信は準備中です」と知らせる。**送れたとは言わない**（開発フロー 4章「見本・模擬は実際の送信の成功に見せない」）。
 * - 受け取る（`listen`）: 登録の `run: 'watch'`（時刻・イベントの監視）の境界。接続の設定（ペアリング済みの端末・中継）を見て
 *   つなぎ、届いたものを `on` で渡す。P4 で Dashboard の `Runner`（`WIDGET_RUNNERS`）として動かす（未配置でも受け取る）。P2 の
 *   `PENDING_TRANSPORT` は何も届けない（`Runner` も登録しない）。全体設定の「表示テスト」の「受信: …」（開発用のビルドだけ）は、
 *   この境界を通さずに見本を一覧に入れる（`status.ts` の `shareTestDeliver`）。
 * - 鍵（ペアリングの鍵）は保存も書き出しもしない（実装ガイド「受け渡し」）。
 */
import type { ShareItem } from './share';

export type Incoming = Omit<ShareItem, 'id' | 'dir' | 't' | 'seen' | 'pending'>;
export type SendResult = Readonly<{ ok: true; via: string; held: number }> | Readonly<{ ok: false; reason: 'pending' | 'failed' }>;

export type ShareTransport = Readonly<{
  name: string;
  send: (item: Readonly<{ kind: ShareItem['kind']; text: string; img?: string }>, to: readonly string[]) => Promise<SendResult>;
  /** Starts receiving; returns the stop. */
  listen: (on: (it: Incoming) => void) => () => void;
}>;

export const PENDING_TRANSPORT: ShareTransport = {
  name: 'pending',
  send: () => Promise.resolve({ ok: false, reason: 'pending' }),
  listen: () => () => {},
};

let transport: ShareTransport = PENDING_TRANSPORT;
export const shareTransport = (): ShareTransport => transport;
export function setShareTransport(t: ShareTransport): void { transport = t; }
export function resetShareTransport(): void { transport = PENDING_TRANSPORT; }
