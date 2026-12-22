/**
 * 受け渡しのこの端末の持ち物（P4g）. どれも**この端末にだけ**置き、書き出し・読み込み・ほかの端末には入れない（実装ガイド
 * 「受け渡し」: 端末を移すときはペアリングし直す。GitHub のトークンと同じ扱い）。
 *
 * - 設定（`ShareConf`）: この端末の名前・ID、中継サーバーの URL、自分の端末からの受け取り方。localStorage の `lgd.rt:share`
 *   （保存データの区画 `lgd.v1:` とは別）。ほかのタブで変えたら `storage` イベントで読み直す。
 * - ペアリングした端末（`Peer`）: 名前・種類・部屋・鍵。鍵は取り出せない `CryptoKey` のまま IndexedDB（`lgd-share`。記録の
 *   保存先とは別のデータベース）に置く。中身を読める形では、どこにも書かない。
 */
import type { DeviceKind } from '../../../app/store/sheets';
import { isBool, isObj, isStr } from '../../shared/guards';
import { randomHex } from './crypto';

export type ShareConf = { id: string; name: string; relay: string; recvAuto: boolean };
/** `at`: when it was paired; `last`: when it was last seen in the room (0: not yet). */
export type Peer = Readonly<{ id: string; n: string; type: DeviceKind; room: string; key: CryptoKey; at: number; last: number }>;

export const CONF_KEY = 'lgd.rt:share';
export const NAME_MAX = 40;
const KINDS: readonly DeviceKind[] = ['phone', 'pc', 'tab'];
export const kindOk = (x: unknown): x is DeviceKind => KINDS.includes(x as DeviceKind);

/** The kind and a first name of this device, from the browser (the person can rename it). */
export function guessDevice(ua: string): { type: DeviceKind; name: string } {
  if (/iPad/.test(ua)) return { type: 'tab', name: 'iPad' };
  if (/iPhone/.test(ua)) return { type: 'phone', name: 'iPhone' };
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? { type: 'phone', name: 'Android' } : { type: 'tab', name: 'Androidタブレット' };
  if (/Macintosh|Mac OS X/.test(ua)) return { type: 'pc', name: 'Mac' };
  if (/Windows/.test(ua)) return { type: 'pc', name: 'Windows' };
  if (/CrOS/.test(ua)) return { type: 'pc', name: 'Chromebook' };
  if (/Linux/.test(ua)) return { type: 'pc', name: 'Linux' };
  return { type: 'pc', name: 'この端末' };
}

/**
 * The relay URL to use, or null: https, or http only for this device (`localhost`, `127.0.0.1`; a relay run with `wrangler dev`).
 * The path is kept (a relay behind a path); the query and the fragment are not.
 */
export function relayBase(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null;
    if (u.username || u.password) return null;
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch { return null; }
}

export function readConf(raw: unknown, ua: string): ShareConf {
  const g = guessDevice(ua);
  const o = isObj(raw) ? raw : {};
  return {
    id: isStr(o.id) && /^[0-9a-f]{32}$/.test(o.id) ? o.id : randomHex(16),
    name: isStr(o.name) && o.name.trim() ? o.name.slice(0, NAME_MAX) : g.name,
    relay: isStr(o.relay) ? o.relay.slice(0, 500) : '',
    recvAuto: isBool(o.recvAuto) ? o.recvAuto : true,
  };
}

export type ConfStore = Readonly<{ load: () => ShareConf; save: (c: ShareConf) => void; watch?: (fn: () => void) => () => void }>;

export function memoryConfStore(init: Partial<ShareConf> = {}): ConfStore {
  let c = { ...readConf({}, ''), ...init };
  return { load: () => ({ ...c }), save: (x) => { c = { ...x }; } };
}

/** localStorage (`lgd.rt:share`); follows the other tabs through `storage` events. */
export function storageConfStore(storage: Pick<Storage, 'getItem' | 'setItem'>, ua: string, events?: Pick<Window, 'addEventListener' | 'removeEventListener'>): ConfStore {
  let mem: ShareConf | null = null;
  const load = (): ShareConf => {
    let raw: unknown = null;
    try { raw = JSON.parse(storage.getItem(CONF_KEY) ?? 'null'); } catch { raw = null; }
    const c = readConf(raw ?? mem, ua);
    if (!raw) save(c);
    return c;
  };
  const save = (c: ShareConf): void => {
    mem = { ...c };
    try { storage.setItem(CONF_KEY, JSON.stringify(c)); } catch { /* kept in memory */ }
  };
  return {
    load, save,
    ...(events ? {
      watch: (fn: () => void) => {
        const h = (e: StorageEvent): void => { if (e.key === CONF_KEY || e.key === null) fn(); };
        events.addEventListener('storage', h as EventListener);
        return () => { events.removeEventListener('storage', h as EventListener); };
      },
    } : {}),
  };
}

export type PeerStore = Readonly<{
  all: () => Promise<Peer[]>;
  put: (p: Peer) => Promise<void>;
  remove: (id: string) => Promise<void>;
}>;

export function memoryPeerStore(init: readonly Peer[] = []): PeerStore & { map: Map<string, Peer> } {
  const map = new Map(init.map(p => [p.id, p]));
  return {
    map,
    all: () => Promise.resolve([...map.values()].sort((a, b) => a.at - b.at)),
    put: (p) => { map.set(p.id, p); return Promise.resolve(); },
    remove: (id) => { map.delete(id); return Promise.resolve(); },
  };
}

/** A stored peer as read back (anything else is dropped). */
export function readPeer(x: unknown): Peer | null {
  if (!isObj(x) || !isStr(x.id) || !/^[0-9a-f]{32}$/.test(x.id) || !isStr(x.room) || !/^[0-9a-f]{64}$/.test(x.room)) return null;
  if (typeof CryptoKey === 'undefined' || !(x.key instanceof CryptoKey) || typeof x.at !== 'number') return null;
  return { id: x.id, n: isStr(x.n) ? x.n.slice(0, NAME_MAX) : '', type: kindOk(x.type) ? x.type : 'pc', room: x.room, key: x.key, at: x.at, last: typeof x.last === 'number' ? x.last : 0 };
}

/** IndexedDB (`lgd-share`, store `peers`), apart from the records (never exported). */
export function idbPeerStore(idb: IDBFactory): PeerStore {
  const NAME = 'lgd-share';
  let db: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => (db ??= new Promise((resolve, reject) => {
    const r = idb.open(NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('peers', { keyPath: 'id' }); };
    r.onsuccess = () => { resolve(r.result); };
    r.onerror = () => { db = null; reject(r.error ?? new Error('indexedDB')); };
  }));
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const s = (await open()).transaction('peers', mode).objectStore('peers');
    return new Promise((resolve, reject) => {
      const q = fn(s);
      q.onsuccess = () => { resolve(q.result); };
      q.onerror = () => { reject(q.error ?? new Error('indexedDB')); };
    });
  };
  return {
    all: async () => (await run<unknown[]>('readonly', s => s.getAll())).map(readPeer).filter((p): p is Peer => !!p).sort((a, b) => a.at - b.at),
    put: async (p) => { await run('readwrite', s => s.put(p)); },
    remove: async (id) => { await run('readwrite', s => s.delete(id)); },
  };
}
