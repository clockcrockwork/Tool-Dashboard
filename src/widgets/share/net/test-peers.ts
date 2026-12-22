/** Tests and stories: two paired devices (the keys are never used: nothing goes over a network there). */
import type { Dashboard } from '../../../app/store/store';
import { reloadPeers, setNetDeps, shareNet, type PeerView } from './hub';
import { memoryConfStore, memoryPeerStore, type Peer, type ShareConf } from './store';

export const testPeers = (now: number): Peer[] => [
  { id: 'd1', n: 'iPhone', type: 'phone', room: 'a'.repeat(64), key: {} as CryptoKey, at: 1, last: now },
  { id: 'd2', n: '仕事用PC', type: 'pc', room: 'b'.repeat(64), key: {} as CryptoKey, at: 2, last: now - 3 * 3600000 },
];

/** Dashboards made after this have the two devices (and this device's settings), with no network. */
export function useTestPeers(now: number, conf: Partial<ShareConf> = {}): void {
  setNetDeps({ net: null, conf: memoryConfStore(conf), peers: memoryPeerStore(testPeers(now)), channel: null, ua: '' });
}

/** The same two as the screen shows them (iPhone connected, 仕事用PC offline). */
export const testPeerViews = (now: number): PeerView[] => testPeers(now).map(p => ({ id: p.id, n: p.n, type: p.type, on: p.id === 'd1', last: p.last }));

/** Stories: show the two on this Dashboard (after its own first read of the paired devices, which finds none there). */
export function showTestPeers(d: Dashboard): void {
  void reloadPeers(d).then(() => { shareNet(d).peers = testPeerViews(d.now()); });
}
