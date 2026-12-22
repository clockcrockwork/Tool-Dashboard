/**
 * 受け渡しのつながりのまとめ役（P4g）. 「端末をつなぐ」・受け渡し・ほかのウィジェットの「別の端末へ送る」が見るもの。
 *
 * - 状態（`shareNet(d)`、画面が読む）: この端末の設定（名前・中継・受け取り方）、ペアリングした端末（名前・種類・接続中か・
 *   最後に見た時刻）、ペアリングの進み具合。
 * - 中継につなぐのは**担当のタブ**だけ（Web Locks の `share`、実装ガイド 7.3「中継サーバーへの接続」）。担当のタブが、
 *   ペアリングした端末ごとに部屋へつなぎ（`link.ts`）、届いたものを受け渡しの一覧へ入れる（`deliver`）。ほかのタブは、送るときに
 *   担当のタブへ頼み（BroadcastChannel `lgd-share`）、接続中かどうかを教えてもらう。
 * - 中継の URL が空・使えない URL・ペアリングした端末が無い・この端末で通信の仕組み（`NetDeps.net`）が無い（テスト・
 *   Storybook）ときは、どこにもつながない（何も起きなければ何もしない）。
 * - 解除: その組の鍵を消す。相手には解除の知らせを送る（相手が閉じていれば中継が預かる）。受け取った側も鍵を消す。
 */
import { reactive } from 'vue';
import type { Dashboard } from '../../../app/store/store';
import type { DeviceKind } from '../../../app/store/sheets';
import { randomHex, tagOf } from './crypto';
import { PeerLink, type ItemIn, type NetHost, type SendOut } from './link';
import { Pairing, type PairView } from './pairing';
import { guessDevice, memoryConfStore, memoryPeerStore, relayBase, type ConfStore, type Peer, type PeerStore, type ShareConf } from './store';

export type ChannelLike = { postMessage: (m: unknown) => void; onmessage: ((e: { data: unknown }) => void) | null; close: () => void };
export type NetDeps = Readonly<{
  /** The network (WebSocket, WebRTC, the relay's STUN list); null: none (tests, Storybook). */
  net: NetHost | null;
  conf: ConfStore;
  peers: PeerStore;
  /** The channel to the other tabs; null: none. */
  channel: (() => ChannelLike) | null;
  ua: string;
}>;

const noDeps = (): NetDeps => ({ net: null, conf: memoryConfStore(), peers: memoryPeerStore(), channel: null, ua: '' });
let deps: NetDeps = noDeps();
/** The app sets the browser's (`main.ts`); tests set fakes. Dashboards made after this use them. */
export function setNetDeps(x: NetDeps): void { deps = x; }
/** Back to none (tests). */
export function resetNetDeps(): void { deps = noDeps(); }
export const netDeps = (): NetDeps => deps;

export type PeerView = { id: string; n: string; type: DeviceKind; on: boolean; last: number };
export type NetState = {
  conf: ShareConf;
  type: DeviceKind;
  peers: PeerView[];
  /** The paired devices have been read. */
  loaded: boolean;
  pair: PairView;
};
/** How sending went, for the list and the toast. */
export type NetSent = Readonly<{ direct: number; relay: number; held: number; full: number; fail: number }>;

const RPC_MS = 15_000;

class Hub {
  readonly st: NetState;
  private keys = new Map<string, Peer>();
  private readonly links = new Map<string, PeerLink>();
  private pairing: Pairing | null = null;
  private owner = false;
  private ch: ChannelLike | null = null;
  private readonly rpcs = new Map<string, (r: NetSent) => void>();
  private offConf: (() => void) | null = null;
  private running = false;
  private onItem: ((x: ItemIn, dev: string, via: string) => void) | null = null;
  private onGone: ((name: string) => void) | null = null;

  constructor(private readonly d: Dashboard, private readonly x: NetDeps) {
    const conf = x.conf.load();
    this.st = reactive<NetState>({
      conf, type: guessDevice(x.ua).type, peers: [], loaded: false,
      pair: { mode: 'show', st: 'off', code: '', at: 0, sas: [], other: '', msg: '' },
    });
    void this.load();
  }

  get base(): string | null { return relayBase(this.st.conf.relay); }

  async load(): Promise<void> {
    let all: Peer[] = [];
    try { all = await this.x.peers.all(); } catch { all = []; }
    this.keys = new Map(all.map(p => [p.id, p]));
    const old = new Map(this.st.peers.map(p => [p.id, p]));
    this.st.peers = all.map(p => ({ id: p.id, n: p.n, type: p.type, on: old.get(p.id)?.on ?? false, last: Math.max(p.last, old.get(p.id)?.last ?? 0) }));
    this.st.loaded = true;
    this.sync();
  }

  /** Started by the share widget's runner (every tab). */
  start(owns: () => boolean, onOwner: (fn: () => void) => () => void, onItem: (x: ItemIn, dev: string, via: string) => void, onGone: (name: string) => void): () => void {
    this.running = true;
    this.onItem = onItem;
    this.onGone = onGone;
    this.owner = owns();
    const offOwner = onOwner(() => { const o = owns(); if (o !== this.owner) { this.owner = o; this.sync(); this.tell({ t: 'state' }); } });
    this.offConf = this.x.conf.watch?.(() => { this.st.conf = this.x.conf.load(); this.sync(); }) ?? null;
    try { this.ch = this.x.channel?.() ?? null; } catch { this.ch = null; }
    if (this.ch) this.ch.onmessage = (e) => { void this.fromTab(e.data); };
    this.tell({ t: 'ask' });
    this.sync();
    return () => {
      this.running = false;
      offOwner();
      this.offConf?.();
      this.offConf = null;
      this.ch?.close();
      this.ch = null;
      this.owner = false;
      this.sync();
    };
  }

  private tell(m: Record<string, unknown>): void {
    if (m.t === 'state') m = { t: 'state', owner: this.owner, peers: this.st.peers.map(p => ({ id: p.id, on: p.on, last: p.last })) };
    try { this.ch?.postMessage(m); } catch { /* closed */ }
  }

  private async fromTab(m: unknown): Promise<void> {
    if (typeof m !== 'object' || m === null) return;
    const o = m as Record<string, unknown>;
    if (o.t === 'ask' && this.owner) this.tell({ t: 'state' });
    else if (o.t === 'state' && !this.owner && o.owner === true && Array.isArray(o.peers)) {
      for (const x of o.peers as { id?: unknown; on?: unknown; last?: unknown }[]) {
        const p = this.st.peers.find(v => v.id === x.id);
        if (p) { p.on = x.on === true; if (typeof x.last === 'number') p.last = x.last; }
      }
    } else if (o.t === 'peers') await this.load();
    else if (o.t === 'send' && this.owner && typeof o.rid === 'string' && Array.isArray(o.ids)) {
      const r = await this.sendHere(o.item as ItemIn | 'bye', o.ids.filter((v): v is string => typeof v === 'string'));
      this.tell({ t: 'sent', rid: o.rid, r });
    } else if (o.t === 'sent' && typeof o.rid === 'string') {
      const f = this.rpcs.get(o.rid);
      this.rpcs.delete(o.rid);
      f?.(o.r as NetSent);
    }
  }

  /** Connects (owner tab, a usable relay, the network) or lets go. */
  private sync(): void {
    const base = this.base;
    const want = this.running && this.owner && !!base && !!this.x.net;
    for (const [id, l] of this.links) {
      if (!want || l.peer.room !== this.keys.get(id)?.room || l.base !== base) {
        l.stop();
        this.links.delete(id);
      }
    }
    if (!want || !base || !this.x.net) {
      for (const p of this.st.peers) p.on = false;
      return;
    }
    for (const p of this.keys.values()) if (!this.links.has(p.id)) void this.open(p, base, this.x.net);
  }

  private async open(p: Peer, base: string, net: NetHost): Promise<void> {
    const tag = await tagOf(this.st.conf.id, p.room);
    if (this.links.has(p.id) || this.keys.get(p.id)?.room !== p.room || this.base !== base || !this.owner || !this.running) return;
    const l: PeerLink = new PeerLink(net, base, p, { id: this.st.conf.id, name: this.st.conf.name, type: this.st.type }, tag, {
      state: () => {
        const v = this.st.peers.find(x => x.id === p.id);
        if (!v || this.links.get(p.id) !== l) return;
        if (v.on !== l.on) {
          v.on = l.on;
          v.last = net.now();
          void this.x.peers.put({ ...(this.keys.get(p.id) ?? p), last: v.last }).catch(() => undefined);
        }
        this.tell({ t: 'state' });
      },
      item: (it, via) => { this.onItem?.(it, this.st.peers.find(x => x.id === p.id)?.n ?? p.n, via); },
      hey: (n, type) => {
        const k = this.keys.get(p.id);
        if (!k || (k.n === n && k.type === type)) return;
        const next = { ...k, n, type };
        this.keys.set(p.id, next);
        const v = this.st.peers.find(x => x.id === p.id);
        if (v) { v.n = n; v.type = type; }
        // Same key and room: renaming does not reconnect.
        const link = this.links.get(p.id);
        if (link) link.peer = next;
        void this.x.peers.put(next).then(() => { this.tell({ t: 'peers' }); }, () => undefined);
      },
      bye: () => { void this.forget(p.id, true); },
    });
    this.links.set(p.id, l);
    l.start();
  }

  /** Sends to the paired devices `ids` from this tab (it is in charge). */
  private async sendHere(item: ItemIn | 'bye', ids: readonly string[]): Promise<NetSent> {
    const out: Record<SendOut, number> = { direct: 0, relay: 0, held: 0, full: 0, fail: 0 };
    await Promise.all(ids.map(async (id) => {
      const l = this.links.get(id);
      out[l ? await l.send(item).catch(() => 'fail' as const) : 'fail']++;
    }));
    return out;
  }

  /** Sends from any tab: here when in charge, else asks the tab in charge. */
  send(item: ItemIn | 'bye', ids: readonly string[]): Promise<NetSent> {
    if (this.owner || !this.ch) return this.sendHere(item, ids);
    const rid = randomHex(8);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.rpcs.delete(rid); resolve({ direct: 0, relay: 0, held: 0, full: 0, fail: ids.length }); }, RPC_MS);
      this.rpcs.set(rid, (r) => { clearTimeout(timer); resolve(r); });
      this.tell({ t: 'send', rid, item, ids: [...ids] });
    });
  }

  setConf(patch: Partial<ShareConf>): void {
    const relayBefore = this.base;
    const nameBefore = this.st.conf.name;
    Object.assign(this.st.conf, patch);
    this.x.conf.save({ ...this.st.conf });
    if (this.base !== relayBefore || this.st.conf.name !== nameBefore) {
      // The name goes out when a link (re)connects: reconnect so the other devices learn it.
      for (const l of this.links.values()) l.stop();
      this.links.clear();
      this.sync();
    }
  }

  /**
   * Removes a paired device here (its key goes); `told`: it unpaired us (else we tell it). `reached`: the notice got to it or the
   * relay keeps it for it (when not, it still shows this device as paired until it is unpaired there too).
   */
  async forget(id: string, told: boolean): Promise<{ n: string; reached: boolean }> {
    const p = this.keys.get(id);
    const name = p?.n ?? this.st.peers.find(x => x.id === id)?.n ?? '';
    let reached = told;
    if (!told && p) {
      const r = await this.send('bye', [id]);
      reached = r.direct + r.relay + r.held > 0;
    }
    this.links.get(id)?.stop();
    this.links.delete(id);
    this.keys.delete(id);
    this.st.peers = this.st.peers.filter(x => x.id !== id);
    await this.x.peers.remove(id).catch(() => undefined);
    this.tell({ t: 'peers' });
    if (told) this.onGone?.(name);
    return { n: name, reached };
  }

  // ---------------------------------------------------------------- pairing

  /** `relayOnce`: a relay for this pairing only (from a pairing link, on a device with none); kept only when it pairs. */
  pairStart(mode: 'show' | 'enter', code = '', relayOnce?: string): void {
    this.pairing?.stop();
    this.pairing = null;
    const once = relayOnce && !this.base ? relayBase(relayOnce) : null;
    const base = once ?? this.base;
    if (!base || !this.x.net) {
      Object.assign(this.st.pair, { mode, st: 'off', code: '', sas: [], other: '', msg: '' });
      return;
    }
    const pg = new Pairing({
      host: this.x.net, base, self: { id: this.st.conf.id, name: this.st.conf.name, type: this.st.type }, view: this.st.pair,
      onDone: (peer) => {
        if (once && !this.base) this.setConf({ relay: once });
        void (async () => {
          await this.x.peers.put(peer).catch(() => undefined);
          await this.load();
          this.tell({ t: 'peers' });
          this.d.toast('「' + peer.n + '」とつながりました', 'ok');
        })();
      },
    });
    this.pairing = pg;
    if (mode === 'show') void pg.show();
    else void pg.enter(code);
  }
  pairSame(): void { void this.pairing?.same(); }
  pairDiffer(): void { this.pairing?.differ(); }
  pairStop(): void {
    this.pairing?.stop();
    this.pairing = null;
  }
}

const hubs = new WeakMap<Dashboard, Hub>();
function hubOf(d: Dashboard): Hub {
  let h = hubs.get(d);
  if (!h) { h = new Hub(d, deps); hubs.set(d, h); }
  return h;
}

export const shareNet = (d: Dashboard): NetState => hubOf(d).st;
export const startShareNet = (d: Dashboard, owns: () => boolean, onOwner: (fn: () => void) => () => void, onItem: (x: ItemIn, dev: string, via: string) => void, onGone: (name: string) => void): (() => void) =>
  hubOf(d).start(owns, onOwner, onItem, onGone);
export const netSend = (d: Dashboard, item: ItemIn, ids: readonly string[]): Promise<NetSent> => hubOf(d).send(item, ids);
export const setShareConf = (d: Dashboard, patch: Partial<ShareConf>): void => { hubOf(d).setConf(patch); };
export const forgetPeer = (d: Dashboard, id: string): Promise<{ n: string; reached: boolean }> => hubOf(d).forget(id, false);
export const pairStart = (d: Dashboard, mode: 'show' | 'enter', code?: string, relayOnce?: string): void => { hubOf(d).pairStart(mode, code, relayOnce); };
export const pairSame = (d: Dashboard): void => { hubOf(d).pairSame(); };
export const pairDiffer = (d: Dashboard): void => { hubOf(d).pairDiffer(); };
export const pairStop = (d: Dashboard): void => { hubOf(d).pairStop(); };
/** Whether this Dashboard can connect (a usable relay URL and the network here). */
export const netUsable = (d: Dashboard): boolean => !!hubOf(d).base && !!deps.net;
/** Reads the paired devices again (tests, stories). */
export const reloadPeers = (d: Dashboard): Promise<void> => hubOf(d).load();
