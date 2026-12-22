/**
 * 受け渡しのつながりのブラウザの部分（P4g の通信の境界 adapter.ts。`main.ts` が入れる）. WebSocket（中継の部屋）、WebRTC（直接）、中継が名指す STUN、
 * この端末の設定（localStorage `lgd.rt:share`）、ペアリングした端末（IndexedDB `lgd-share`）、タブ間の知らせ（BroadcastChannel）。
 */
import type { ChannelLike, NetDeps } from './hub';
import type { WsLike } from './link';
import { idbPeerStore, storageConfStore } from './store';

/** The browser's WebSocket as the small shape `link.ts` uses (text frames only). */
function wsOf(url: string): WsLike {
  const w = new WebSocket(url);
  const x: WsLike = {
    get readyState() { return w.readyState; },
    send: (s) => { w.send(s); },
    close: () => { w.close(); },
    onopen: null, onmessage: null, onclose: null, onerror: null,
  };
  w.addEventListener('open', () => { x.onopen?.(); });
  w.addEventListener('message', (e) => { x.onmessage?.({ data: e.data }); });
  w.addEventListener('close', () => { x.onclose?.(); });
  w.addEventListener('error', () => { x.onerror?.(); });
  return x;
}

function channelOf(name: string): ChannelLike {
  const c = new BroadcastChannel(name);
  const x: ChannelLike = { postMessage: (m) => { c.postMessage(m); }, onmessage: null, close: () => { c.close(); } };
  c.addEventListener('message', (e) => { x.onmessage?.({ data: e.data }); });
  return x;
}

export function browserNetDeps(): NetDeps {
  const ice = new Map<string, Promise<RTCIceServer[]>>();
  const iceOf = (base: string): Promise<RTCIceServer[]> => {
    let p = ice.get(base);
    if (!p) {
      p = fetch(base + '/share/ice', { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
        .then(r => (r.ok ? r.json() as Promise<{ iceServers?: RTCIceServer[] }> : { iceServers: [] }))
        .then(j => (Array.isArray(j.iceServers) ? j.iceServers : []))
        .catch(() => { ice.delete(base); return []; });
      ice.set(base, p);
    }
    return p;
  };
  return {
    net: {
      ws: wsOf,
      rtc: typeof RTCPeerConnection === 'function' ? c => new RTCPeerConnection(c) : null,
      ice: iceOf,
      now: () => Date.now(),
    },
    conf: storageConfStore(window.localStorage, navigator.userAgent, window),
    peers: idbPeerStore(window.indexedDB),
    channel: typeof BroadcastChannel === 'function' ? () => channelOf('lgd-share') : null,
    ua: navigator.userAgent,
  };
}
