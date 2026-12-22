/**
 * ペアリングした1台との行き来（P4g、利用者の決定 2026-12-22「直接＋だめなら中継」）.
 *
 * - 中継の部屋（`<中継>/share/link/<部屋>`）に WebSocket でつなぎ続け、相手が居るか（`here`・`peer`）を知る。切れたら
 *   1・2・4…60 秒あけてつなぎ直す。
 * - 送る: 相手が居れば WebRTC の DataChannel で**直接**（つなぎ方は部屋で暗号化して渡す。4秒でつながらない・届いた知らせが
 *   来なければ次へ）。直接がだめなら**中継**が運ぶ。相手が居なければ中継が**預かる**（最大24時間）。どれも同じ暗号文
 *   （`crypto.ts`）で、中継は読めない。直接と中継で同じものが2回届いても、受け取る側は ID で1回にする。
 * - 直接のつながりは、60秒なにも行き来しなければ閉じる（何も起きなければ何もしない、docs/lgd/idle.md）。
 * - 受け取る: 開けない・古い（25時間より前）・形の合わないものは捨てる。受け取ったら中継に知らせ、預かりを消してもらう。
 */
import type { DeviceKind } from '../../../app/store/sheets';
import { SHARE_IMG_LEN, SHARE_TEXT_LEN, type ShareKind } from '../share';
import { randomHex, seal, unseal } from './crypto';
import { kindOk, NAME_MAX, type Peer } from './store';

export type WsLike = {
  readonly readyState: number;
  send: (s: string) => void;
  close: () => void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
};
export type NetHost = Readonly<{
  ws: (url: string) => WsLike;
  /** WebRTC (null: not in this browser, or turned off in tests). */
  rtc: ((c: RTCConfiguration) => RTCPeerConnection) | null;
  /** The STUN servers the relay names (`/share/ice`). */
  ice: (base: string) => Promise<RTCIceServer[]>;
  now: () => number;
}>;

export type ItemIn = Readonly<{ kind: ShareKind; text: string; img?: string; name?: string }>;
export type SendOut = 'direct' | 'relay' | 'held' | 'full' | 'fail';
export type LinkEvents = Readonly<{
  state: () => void;
  item: (x: ItemIn, via: '直接' | '中継') => void;
  hey: (n: string, type: DeviceKind) => void;
  bye: () => void;
}>;
export type Self = Readonly<{ id: string; name: string; type: DeviceKind }>;

export const LINK_MS = Object.freeze({ direct: 4000, ack: 4000, relay: 8000, idle: 60_000, retryMax: 60_000, maxAge: 25 * 3600_000 });
/** Larger messages go through the relay only (a DataChannel message is kept well under its limit). */
export const DIRECT_MAX = 200_000;
const SEEN_MAX = 500;

/** A received item as checked (anything else is dropped). */
export function readItem(p: unknown, now: number): ItemIn | 'bye' | null {
  if (typeof p !== 'object' || p === null) return null;
  const o = p as Record<string, unknown>;
  if (typeof o.t !== 'number' || o.t < now - LINK_MS.maxAge || o.t > now + LINK_MS.maxAge) return null;
  if (o.k === 'bye') return 'bye';
  if (o.k !== 'item' || (o.kind !== 'text' && o.kind !== 'url' && o.kind !== 'img') || typeof o.text !== 'string') return null;
  const img = typeof o.img === 'string' && /^data:image\/(?:jpeg|png|webp);base64,/.test(o.img) && o.img.length <= SHARE_IMG_LEN ? o.img : undefined;
  if (o.kind === 'img' && !img) return null;
  return {
    kind: o.kind, text: o.text.slice(0, SHARE_TEXT_LEN),
    ...(img ? { img } : {}),
    ...(typeof o.name === 'string' && o.name ? { name: o.name.slice(0, 120) } : {}),
  };
}

const wait = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

/** The WebRTC side of a link: one DataChannel, its signaling through the room (sealed). */
class Direct {
  readonly pc: RTCPeerConnection;
  dc: RTCDataChannel | null = null;
  open = false;
  private idle: ReturnType<typeof setTimeout> | undefined;
  constructor(pc: RTCPeerConnection, private readonly polite: boolean, private readonly sig: (m: unknown) => void, private readonly onMsg: (s: string) => void, private readonly onEnd: () => void) {
    this.pc = pc;
    pc.onicecandidate = (e) => { if (e.candidate) sig({ k: 'ice', c: e.candidate.toJSON() }); };
    pc.ondatachannel = (e) => { this.use(e.channel); };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.close(); };
  }
  private use(dc: RTCDataChannel): void {
    this.dc = dc;
    dc.onopen = () => { this.open = true; this.touch(); };
    dc.onclose = () => { this.close(); };
    dc.onmessage = (e) => { this.touch(); if (typeof e.data === 'string') this.onMsg(e.data); };
  }
  touch(): void {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => { this.close(); }, LINK_MS.idle);
  }
  async offer(): Promise<void> {
    this.use(this.pc.createDataChannel('lgd'));
    await this.pc.setLocalDescription(await this.pc.createOffer());
    this.sig({ k: 'offer', sdp: this.pc.localDescription?.sdp ?? '' });
  }
  async signal(m: Record<string, unknown>): Promise<void> {
    if ((m.k === 'offer' || m.k === 'answer') && typeof m.sdp === 'string') {
      if (m.k === 'offer' && this.pc.signalingState !== 'stable') {
        // Both offered at once: the polite side gives way, the other ignores the incoming offer.
        if (!this.polite) return;
        await this.pc.setLocalDescription({ type: 'rollback' });
      }
      if (m.k === 'answer' && this.pc.signalingState !== 'have-local-offer') return;
      await this.pc.setRemoteDescription({ type: m.k, sdp: m.sdp });
      if (m.k === 'offer') {
        await this.pc.setLocalDescription(await this.pc.createAnswer());
        this.sig({ k: 'answer', sdp: this.pc.localDescription?.sdp ?? '' });
      }
    } else if (m.k === 'ice' && typeof m.c === 'object' && m.c !== null) {
      await this.pc.addIceCandidate(m.c as RTCIceCandidateInit).catch(() => undefined);
    }
  }
  send(s: string): boolean {
    if (!this.open || this.dc?.readyState !== 'open') return false;
    try { this.dc.send(s); this.touch(); return true; } catch { return false; }
  }
  close(): void {
    if (!this.open && this.pc.connectionState === 'closed') return;
    clearTimeout(this.idle);
    this.open = false;
    try { this.dc?.close(); } catch { /* gone */ }
    try { this.pc.close(); } catch { /* gone */ }
    this.onEnd();
  }
}

export class PeerLink {
  /** The socket to the relay is open. */
  up = false;
  /** The other device is in the room. */
  on = false;
  private ws: WsLike | null = null;
  private retry = 0;
  private stopped = true;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly waits = new Map<string, (r: { held: boolean } | { err: string }) => void>();
  private readonly acks = new Map<string, () => void>();
  private direct: Direct | null = null;
  private readonly seen = new Set<string>();

  constructor(
    private readonly host: NetHost, readonly base: string, public peer: Peer, private readonly self: Self,
    private readonly tag: string, private readonly ev: LinkEvents,
  ) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(); } catch { /* gone */ }
    this.direct?.close();
    this.direct = null;
    this.endWaits();
    if (this.up || this.on) { this.up = false; this.on = false; this.ev.state(); }
  }

  private endWaits(): void {
    for (const f of this.waits.values()) f({ err: 'gone' });
    this.waits.clear();
  }

  private connect(): void {
    const url = this.base.replace(/^http/, 'ws') + '/share/link/' + this.peer.room + '?d=' + this.tag;
    let ws: WsLike;
    try { ws = this.host.ws(url); } catch { this.later(); return; }
    this.ws = ws;
    ws.onopen = () => { if (this.ws !== ws) return; this.retry = 0; this.up = true; this.ev.state(); };
    ws.onmessage = (e) => { if (this.ws === ws) void this.fromRelay(String(e.data)); };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.up = false;
      this.on = false;
      this.endWaits();
      this.direct?.close();
      this.ev.state();
      this.later();
    };
    ws.onerror = () => { /* onclose follows */ };
  }

  private later(): void {
    if (this.stopped) return;
    const ms = Math.min(LINK_MS.retryMax, 1000 * 2 ** this.retry++);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (!this.stopped && !this.ws) this.connect(); }, ms);
  }

  private raw(m: unknown): boolean {
    const ws = this.ws;
    if (!ws || !this.up) return false;
    try { ws.send(JSON.stringify(m)); return true; } catch { return false; }
  }
  private async sig(m: unknown): Promise<void> {
    this.raw({ t: 'sig', c: await seal(this.peer.key, m) });
  }

  private async fromRelay(raw: string): Promise<void> {
    let m: Record<string, unknown>;
    try { m = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
    if (m.t === 'here' || m.t === 'peer') {
      const on = m.on === true;
      if (on !== this.on) { this.on = on; this.ev.state(); }
      if (on) void this.sig({ k: 'hey', n: this.self.name, type: this.self.type });
      else this.direct?.close();
    } else if (m.t === 'sig' && typeof m.c === 'string') {
      const p = await unseal(this.peer.key, m.c);
      if (typeof p === 'object' && p !== null) await this.signal(p as Record<string, unknown>);
    } else if (m.t === 'msg' && typeof m.id === 'string' && typeof m.c === 'string') {
      if (await this.take(m.id, m.c, '中継')) this.raw({ t: 'ack', id: m.id });
    } else if ((m.t === 'ok' || m.t === 'err') && typeof m.id === 'string') {
      const f = this.waits.get(m.id);
      this.waits.delete(m.id);
      f?.(m.t === 'ok' ? { held: m.held === true } : { err: typeof m.why === 'string' ? m.why : 'err' });
    }
  }

  private async signal(p: Record<string, unknown>): Promise<void> {
    if (p.k === 'hey') {
      if (typeof p.n === 'string' && p.n.trim() && kindOk(p.type)) this.ev.hey(p.n.slice(0, NAME_MAX), p.type);
      return;
    }
    if (p.k === 'offer' && !this.direct) await this.newDirect();
    await this.direct?.signal(p).catch(() => { this.direct?.close(); });
  }

  private async newDirect(): Promise<Direct | null> {
    if (!this.host.rtc) return null;
    let servers: RTCIceServer[] = [];
    try { servers = await this.host.ice(this.base); } catch { servers = []; }
    if (this.direct) return this.direct;
    let pc: RTCPeerConnection;
    try { pc = this.host.rtc({ iceServers: servers }); } catch { return null; }
    const d: Direct = new Direct(pc, this.self.id < this.peer.id, (m) => { void this.sig(m); }, (s) => { void this.fromDirect(s); }, () => { if (this.direct === d) this.direct = null; });
    this.direct = d;
    return d;
  }

  private async fromDirect(raw: string): Promise<void> {
    let m: Record<string, unknown>;
    try { m = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
    if (m.t === 'msg' && typeof m.id === 'string' && typeof m.c === 'string') {
      if (await this.take(m.id, m.c, '直接')) this.direct?.send(JSON.stringify({ t: 'ack', id: m.id }));
    } else if (m.t === 'ack' && typeof m.id === 'string') {
      const f = this.acks.get(m.id);
      this.acks.delete(m.id);
      f?.();
    }
  }

  /** Opens and hands over a received message once (true: it was ours to read, so tell the relay). */
  private async take(id: string, c: string, via: '直接' | '中継'): Promise<boolean> {
    const p = await unseal(this.peer.key, c);
    if (p === null) return false;
    if (this.seen.has(id)) return true;
    this.seen.add(id);
    if (this.seen.size > SEEN_MAX) this.seen.delete(this.seen.values().next().value ?? '');
    const it = readItem(p, this.host.now());
    if (it === 'bye') this.ev.bye();
    else if (it) this.ev.item(it, via);
    return true;
  }

  /** Sends an item (or the unpairing notice): directly, else through the relay, else held there. */
  async send(payload: ItemIn | 'bye'): Promise<SendOut> {
    const id = randomHex(8);
    const c = await seal(this.peer.key, payload === 'bye' ? { k: 'bye', t: this.host.now() } : { k: 'item', ...payload, t: this.host.now() });
    if (this.on && this.host.rtc && c.length <= DIRECT_MAX && await this.viaDirect(id, c)) return 'direct';
    return this.viaRelay(id, c);
  }

  private async viaDirect(id: string, c: string): Promise<boolean> {
    let d = this.direct;
    if (!d) {
      d = await this.newDirect();
      if (!d) return false;
      try { await d.offer(); } catch { d.close(); return false; }
    }
    for (let t = 0; !d.open && t < LINK_MS.direct; t += 100) await wait(100);
    if (!d.open) return false;
    const acked = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => { this.acks.delete(id); resolve(false); }, LINK_MS.ack);
      this.acks.set(id, () => { clearTimeout(timer); resolve(true); });
    });
    if (!d.send(JSON.stringify({ t: 'msg', id, c }))) { this.acks.delete(id); return false; }
    return acked;
  }

  private viaRelay(id: string, c: string): Promise<SendOut> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.waits.delete(id); resolve('fail'); }, LINK_MS.relay);
      this.waits.set(id, (r) => {
        clearTimeout(timer);
        resolve('err' in r ? (r.err === 'full' || r.err === 'large' ? 'full' : 'fail') : r.held ? 'held' : 'relay');
      });
      if (!this.raw({ t: 'msg', id, c })) { clearTimeout(timer); this.waits.delete(id); resolve('fail'); }
    });
  }
}
