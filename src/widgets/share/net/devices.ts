/**
 * 「端末をつなぐ」シートの計算（P4g、仕様書 9章「ペアリングと端末の管理」）. 状態は `hub.ts`。
 *
 * - QR は本物（`uqr`）。中身は、このダッシュボードを開いてコードを入れる URL（`#pair=<コード>&relay=<中継>`）。相手の端末の
 *   カメラで読むと、そのままコードの入力まで進む。相手の中継サーバーの欄が空なら、QR の中継を入れる（空でなければ変えない）。
 *   どちらの中継でも、確認の絵文字が合わなければつながらない。
 * - 自分の端末の行: 種類のアイコン、名前、接続中か「オフライン・N分前」、解除。
 */
import { encode } from 'uqr';
import type { Dashboard } from '../../../app/store/store';
import { agoText } from '../../../app/store/sheets';
import { forgetPeer, pairStart, setShareConf, shareNet, type PeerView } from './hub';
import { relayBase } from './store';

/** The QR of `text` as one SVG path (`size` × `size` modules, no border). */
export function qrOf(text: string): { size: number; d: string } {
  const q = encode(text, { ecc: 'M', border: 0 });
  let d = '';
  q.data.forEach((row, y) => { row.forEach((on, x) => { if (on) d += 'M' + String(x) + ' ' + String(y) + 'h1v1h-1z'; }); });
  return { size: q.size, d };
}

/** The link in the QR: this page with the code (and the relay) after `#`, so nothing of it goes to a server. */
export function pairLink(page: string, code: string, relay: string): string {
  const u = new URL(page);
  u.hash = 'pair=' + code + (relay ? '&relay=' + encodeURIComponent(relay) : '');
  return u.toString();
}

/** Reads `#pair=…&relay=…` (null when it is not a pairing link). */
export function readPairLink(hash: string): { code: string; relay: string } | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const code = p.get('pair') ?? '';
  if (!/^\d{6}$/.test(code)) return null;
  const relay = relayBase(p.get('relay') ?? '') ?? '';
  return { code, relay };
}

/**
 * Opened from a pairing QR: the devices sheet in 「コードを入力」 with the code, pairing at once. The relay from the link is used
 * only when this device has none. Returns whether it was a pairing link (the caller removes the `#…` from the address).
 */
export function takePairLink(d: Dashboard, hash: string): boolean {
  const l = readPairLink(hash);
  if (!l) return false;
  const net = shareNet(d);
  if (!relayBase(net.conf.relay) && l.relay) setShareConf(d, { relay: l.relay });
  d.openPanel('devices', { devFrom: 'none', sel: null });
  pairStart(d, 'enter', l.code);
  return true;
}

/** 「2台とつながっています」 (paired devices in the room now), 「2台・オフライン」, 「未接続」 (none paired). */
export function devCountText(peers: readonly PeerView[]): string {
  if (!peers.length) return '未接続';
  const on = peers.filter(x => x.on).length;
  return on ? String(on) + '台とつながっています' : String(peers.length) + '台・オフライン';
}

/** The status of a paired device (「接続中」, 「オフライン・3時間前」). */
export function peerStatus(p: PeerView, now: number): string {
  return p.on ? '接続中' : p.last ? 'オフライン・' + agoText(now, p.last) : 'オフライン';
}

/** 「解除」: confirmed first; the key of that pair goes, and the other device is told. */
export function askUnpair(d: Dashboard, id: string): void {
  const name = shareNet(d).peers.find(x => x.id === id)?.n ?? '';
  d.confirm({
    title: '「' + name + '」との接続を解除しますか？',
    msg: 'この端末とは送り合えなくなり、2台の鍵を消します。もう一度つなぐには、コードかQRでペアリングし直します。',
    two: true, okLabel: '解除する', bad: true,
    onOk: () => { void forgetPeer(d, id).then((n) => { d.toast('「' + n + '」との接続を解除しました', 'info'); }); },
  });
}
