/**
 * Tests: the relay's rooms in memory (the same `RoomCore` the Durable Object runs, relay/src/share.ts) behind fake WebSockets,
 * so two Dashboards can pair and send to each other without a network. No WebRTC (`rtc: null`): everything goes through the relay.
 */
import { RoomCore, roomOf, tagOk, type RoomStore, type Sock } from '../../../../relay/src/share';
import type { NetHost, WsLike } from './link';

type Room = { core: RoomCore; socks: Sock[] };

export function memStore(): RoomStore & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return {
    map,
    get: k => Promise.resolve(map.get(k)),
    put: (k, v) => { map.set(k, v); return Promise.resolve(); },
    delete: (ks) => { for (const k of ks) map.delete(k); return Promise.resolve(); },
    list: p => Promise.resolve(new Map([...map].filter(([k]) => k.startsWith(p)).sort(([a], [b]) => a.localeCompare(b)))),
    setAlarm: () => Promise.resolve(),
  };
}

export type FakeRelay = Readonly<{
  base: string;
  host: (now?: () => number) => NetHost;
  /** Rooms by `kind:name` (to look at what is held). */
  rooms: Map<string, Room & { store: ReturnType<typeof memStore> }>;
  /** Sockets now open. */
  open: () => number;
  /** Cuts every socket (the relay went away). */
  drop: () => void;
}>;

export function fakeRelay(base = 'https://relay.test', clock: () => number = Date.now): FakeRelay {
  const rooms = new Map<string, Room & { store: ReturnType<typeof memStore> }>();
  const live = new Set<() => void>();
  const roomFor = (key: string, kind: 'link' | 'pair'): Room & { store: ReturnType<typeof memStore> } => {
    let r = rooms.get(key);
    if (!r) {
      const socks: Sock[] = [];
      const store = memStore();
      r = { core: new RoomCore(kind, store, () => socks, clock), socks, store };
      rooms.set(key, r);
    }
    return r;
  };
  const ws = (url: string): WsLike => {
    const u = new URL(url);
    const room = roomOf(u.pathname);
    const tag = u.searchParams.get('d') ?? '';
    if (!room || !tagOk(tag) || !url.startsWith(base.replace(/^http/, 'ws'))) throw new Error('bad url ' + url);
    const r = roomFor(room.kind + ':' + room.name, room.kind);
    let state = 0;
    const w: WsLike = {
      get readyState() { return state; },
      send: (s) => {
        if (state !== 1) throw new Error('not open');
        // Like a WebSocket, what was sent before close() still goes out.
        queueMicrotask(() => { void r.core.message(sock, s); });
      },
      close: () => { shut(); },
      onopen: null, onmessage: null, onclose: null, onerror: null,
    };
    const sock: Sock = {
      tag,
      send: (s) => { queueMicrotask(() => { if (state === 1) w.onmessage?.({ data: s }); }); },
      close: () => { shut(); },
    };
    const shut = (): void => {
      if (state > 1) return;
      state = 2;
      live.delete(shut);
      // After the messages already sent (they are queued first).
      queueMicrotask(() => {
        state = 3;
        const i = r.socks.indexOf(sock);
        if (i >= 0) { r.socks.splice(i, 1); r.core.leave(sock); }
        w.onclose?.();
      });
    };
    live.add(shut);
    queueMicrotask(() => {
      if (state !== 0) return;
      state = 1;
      w.onopen?.();
      r.socks.push(sock);
      void r.core.join(sock);
    });
    return w;
  };
  return {
    base,
    host: (now = clock) => ({ ws, rtc: null, ice: () => Promise.resolve([]), now }),
    rooms,
    open: () => live.size,
    drop: () => { for (const f of [...live]) f(); },
  };
}

/** Lets the fake sockets, the crypto and the stores run (they chain many microtasks and a few macrotasks). */
export async function settle(rounds = 30): Promise<void> {
  for (let i = 0; i < rounds; i++) await new Promise((r) => { setTimeout(r, 0); });
}
