/**
 * 受け渡しの中継とシグナリング（P4g、docs/lgd/p4.md「P4g 受け渡し」、仕様書 9章）. 端末どうしが「部屋」で出会い、WebRTC の
 * つなぎ方（シグナリング）を渡し合い、直接つながらないときは中身を運び、相手が閉じていれば預かる。
 *
 * 中継が持つのは、部屋の名前（鍵から作ったハッシュ。鍵そのものは知らない）、つながっている窓口、預かり中の暗号文だけ。中身は
 * ペアリングで交わした鍵で端末どうしが暗号化していて、中継は読めない（`src/widgets/share/net/crypto.ts`）。
 *
 * - `GET <中継>/share/ice` → `{ iceServers }`（直接つなぐための STUN。`ICE_SERVERS`、既定は Cloudflare の公開の STUN）。
 * - `GET <中継>/share/link/<64桁の16進>`（WebSocket）: ペアリングした2台の部屋。預かりあり。
 * - `GET <中継>/share/pair/<64桁の16進>`（WebSocket）: ペアリングの部屋（6桁のコードから作る）。2つまで、預かりなし。
 *
 * 窓口ごとの印（`?d=`、端末ごと・部屋ごとに違うハッシュ）で、同じ端末の窓口どうしを相手と数えない。部屋の中の決まりは
 * `RoomCore`（Cloudflare に依らない。単体テストと e2e が同じものを使う）、`ShareRoom` はそれを Durable Object に載せるだけ。
 */

/** A connected socket of a room, as the core sees it. */
export type Sock = Readonly<{ tag: string; send: (s: string) => void; close: (code: number, reason: string) => void }>;
/** The room's storage (the Durable Object's, or a Map in tests). */
export type RoomStore = Readonly<{
  get: (key: string) => Promise<unknown>;
  put: (key: string, value: unknown) => Promise<void>;
  delete: (keys: string[]) => Promise<unknown>;
  list: (prefix: string) => Promise<Map<string, unknown>>;
  setAlarm: (at: number) => Promise<void>;
}>;
export type RoomKind = 'link' | 'pair';

export const SHARE_LIMITS = Object.freeze({
  /** One message (the encrypted item, base64): an image of 480px is well under this. */
  msg: 400_000,
  /** Held per room: count and total size. */
  heldCount: 30,
  heldTotal: 4_000_000,
  /** How long a held message waits for the other device (仕様書 9章「最大24時間預ける」). */
  heldMs: 24 * 3600_000,
  /** Sockets per room: a pair room has the two devices; a link room a few (tabs of browsers without Web Locks). */
  pairSockets: 2,
  linkSockets: 6,
  /** Parts of a held message (a stored value is kept small). */
  part: 100_000,
});

const ID = /^[\w-]{1,40}$/;
type Meta = Readonly<{ id: string; from: string; parts: number; size: number; exp: number }>;
const heldKey = (exp: number, id: string): string => 'h:' + String(exp).padStart(15, '0') + ':' + id;
const partKey = (id: string, i: number): string => 'p:' + id + ':' + String(i);

/** The rules of one room (no Cloudflare API: the Durable Object, the unit tests and the e2e relay use it). */
export class RoomCore {
  constructor(private readonly kind: RoomKind, private readonly store: RoomStore, private readonly socks: () => readonly Sock[], private readonly now: () => number = Date.now) {}

  /** Another device is in the room (as `s` sees it: sockets of its own device do not count). */
  private otherOn(s: Sock): boolean {
    return this.socks().some(x => x !== s && x.tag !== s.tag);
  }
  private tellOthers(s: Sock): void {
    for (const x of this.socks()) if (x !== s && x.tag !== s.tag) x.send(JSON.stringify({ t: 'peer', on: this.otherOn(x) }));
  }

  /** A socket came in (already in `socks()`). */
  async join(s: Sock): Promise<void> {
    const max = this.kind === 'pair' ? SHARE_LIMITS.pairSockets : SHARE_LIMITS.linkSockets;
    if (this.socks().length > max) { s.close(1008, 'full'); return; }
    s.send(JSON.stringify({ t: 'here', on: this.otherOn(s) }));
    this.tellOthers(s);
    if (this.kind === 'link') await this.giveHeld(s);
  }

  /** A socket left (no longer in `socks()`). */
  leave(s: Sock): void {
    for (const x of this.socks()) if (x.tag !== s.tag) x.send(JSON.stringify({ t: 'peer', on: this.otherOn(x) }));
  }

  async message(s: Sock, raw: string): Promise<void> {
    if (raw.length > SHARE_LIMITS.msg + 200) { s.send(JSON.stringify({ t: 'err', why: 'large' })); return; }
    let m: unknown;
    try { m = JSON.parse(raw); } catch { return; }
    if (typeof m !== 'object' || m === null) return;
    const o = m as Record<string, unknown>;
    if (o.t === 'sig' && typeof o.c === 'string') {
      // Signaling and greetings: to the other device now, never kept.
      for (const x of this.socks()) if (x !== s && x.tag !== s.tag) x.send(JSON.stringify({ t: 'sig', c: o.c }));
      return;
    }
    if (this.kind !== 'link') return;
    if (o.t === 'msg' && typeof o.id === 'string' && ID.test(o.id) && typeof o.c === 'string') {
      // Kept first, also when the other device is in the room: its socket may be half gone (a phone whose screen went off
      // before TCP noticed), and what is sent there is lost. It stays until that device acknowledges it (`ack`), and is
      // given again when it comes back (the device drops what it already has by the id). Review 2026-12-22.
      const why = await this.hold(s.tag, o.id, o.c);
      const out = JSON.stringify({ t: 'msg', id: o.id, c: o.c });
      let n = 0;
      for (const x of this.socks()) if (x !== s && x.tag !== s.tag) { x.send(out); n++; }
      s.send(JSON.stringify(why ? (n && why === 'full' ? { t: 'ok', id: o.id, held: false } : { t: 'err', id: o.id, why }) : { t: 'ok', id: o.id, held: !n }));
      return;
    }
    if (o.t === 'ack' && typeof o.id === 'string' && ID.test(o.id)) await this.drop(o.id);
  }

  private async metas(): Promise<{ key: string; m: Meta }[]> {
    const all = await this.store.list('h:');
    return [...all].map(([key, m]) => ({ key, m: m as Meta }));
  }

  /** Keeps a message for the other device; the reason when it cannot. */
  private async hold(from: string, id: string, c: string): Promise<string | null> {
    if (c.length > SHARE_LIMITS.msg) return 'large';
    const now = this.now();
    await this.sweep(now);
    const held = await this.metas();
    if (held.some(x => x.m.id === id)) return null;
    if (held.length >= SHARE_LIMITS.heldCount || held.reduce((a, x) => a + x.m.size, 0) + c.length > SHARE_LIMITS.heldTotal) return 'full';
    const exp = now + SHARE_LIMITS.heldMs;
    const parts = Math.max(1, Math.ceil(c.length / SHARE_LIMITS.part));
    for (let i = 0; i < parts; i++) await this.store.put(partKey(id, i), c.slice(i * SHARE_LIMITS.part, (i + 1) * SHARE_LIMITS.part));
    await this.store.put(heldKey(exp, id), { id, from, parts, size: c.length, exp } satisfies Meta);
    const first = held[0]?.m.exp;
    await this.store.setAlarm(first !== undefined ? Math.min(first, exp) : exp);
    return null;
  }

  /** Gives the held messages to a device that came in (not its own); they stay until it acknowledges each. */
  private async giveHeld(s: Sock): Promise<void> {
    await this.sweep(this.now());
    for (const { m } of await this.metas()) {
      if (m.from === s.tag) continue;
      let c = '';
      for (let i = 0; i < m.parts; i++) { const v = await this.store.get(partKey(m.id, i)); c += typeof v === 'string' ? v : ''; }
      s.send(JSON.stringify({ t: 'msg', id: m.id, c, held: true }));
    }
  }

  private async drop(id: string): Promise<void> {
    for (const { key, m } of await this.metas()) {
      if (m.id !== id) continue;
      await this.store.delete([key, ...Array.from({ length: m.parts }, (_, i) => partKey(m.id, i))]);
    }
  }

  /** Deletes what waited longer than 24 hours (and sets the next alarm). */
  async sweep(now: number = this.now()): Promise<void> {
    const held = await this.metas();
    for (const { key, m } of held) {
      if (m.exp > now) continue;
      await this.store.delete([key, ...Array.from({ length: m.parts }, (_, i) => partKey(m.id, i))]);
    }
    const next = held.find(x => x.m.exp > now)?.m.exp;
    if (next !== undefined) await this.store.setAlarm(next);
  }
}

// ---------------------------------------------------------------- Cloudflare (Durable Object)

/** The parts of the Cloudflare runtime used here (no type package: only these). */
type CfSocket = WebSocket & { serializeAttachment?: (v: unknown) => void };
export type DurableState = Readonly<{
  acceptWebSocket: (ws: WebSocket, tags?: string[]) => void;
  getWebSockets: () => WebSocket[];
  getTags: (ws: WebSocket) => string[];
  storage: Readonly<{
    get: (key: string) => Promise<unknown>;
    put: (key: string, value: unknown) => Promise<void>;
    delete: (keys: string[]) => Promise<number>;
    list: (o: { prefix: string }) => Promise<Map<string, unknown>>;
    setAlarm: (at: number) => Promise<void>;
  }>;
}>;
export type RoomNamespace = Readonly<{ idFromName: (name: string) => unknown; get: (id: unknown) => { fetch: (req: Request) => Promise<Response> } }>;

declare const WebSocketPair: new () => Record<0 | 1, CfSocket>;

const sockOf = (state: DurableState, ws: WebSocket): Sock => ({
  tag: state.getTags(ws)[0] ?? '',
  send: (s) => { try { ws.send(s); } catch { /* gone */ } },
  close: (code, reason) => { try { ws.close(code, reason); } catch { /* gone */ } },
});

/** One room as a Durable Object (`ROOMS` in wrangler.toml). Sockets hibernate between messages. */
export class ShareRoom {
  constructor(private readonly state: DurableState) {}

  private core(kind: RoomKind, without?: WebSocket): RoomCore {
    const st = this.state.storage;
    const store: RoomStore = { get: k => st.get(k), put: (k, v) => st.put(k, v), delete: k => st.delete(k), list: p => st.list({ prefix: p }), setAlarm: at => st.setAlarm(at) };
    return new RoomCore(kind, store, () => this.state.getWebSockets().filter(w => w !== without).map(w => sockOf(this.state, w)));
  }
  private kindOf(ws: WebSocket): RoomKind {
    return this.state.getTags(ws)[1] === 'pair' ? 'pair' : 'link';
  }

  async fetch(req: Request): Promise<Response> {
    const u = new URL(req.url);
    const kind: RoomKind = u.searchParams.get('k') === 'pair' ? 'pair' : 'link';
    const tag = u.searchParams.get('d') ?? '';
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    this.state.acceptWebSocket(server, [tag, kind]);
    await this.core(kind).join(sockOf(this.state, server));
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }
  async webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer): Promise<void> {
    if (typeof msg !== 'string') return;
    await this.core(this.kindOf(ws)).message(sockOf(this.state, ws), msg);
  }
  webSocketClose(ws: WebSocket): void {
    this.core(this.kindOf(ws), ws).leave(sockOf(this.state, ws));
  }
  webSocketError(ws: WebSocket): void {
    this.webSocketClose(ws);
  }
  async alarm(): Promise<void> {
    await this.core('link').sweep();
  }
}

// ---------------------------------------------------------------- routes

/** `ICE_SERVERS` (`,` separated `stun:` / `turn:` URLs) → the WebRTC servers; default Cloudflare's public STUN. */
export function iceServersOf(raw: string | undefined): { urls: string[] }[] {
  const urls = (raw?.trim() ? raw : 'stun:stun.cloudflare.com:3478').split(/[\s,]+/).filter(x => /^stuns?:[\w.-]+(?::\d{1,5})?$/.test(x));
  return urls.length ? [{ urls }] : [];
}

/** `/share/link/<hex>` or `/share/pair/<hex>` → the room's kind and name. */
export function roomOf(pathname: string): { kind: RoomKind; name: string } | null {
  const m = /\/share\/(link|pair)\/([0-9a-f]{64})$/.exec(pathname);
  return m ? { kind: m[1] as RoomKind, name: m[2] ?? '' } : null;
}

/** The tag of a socket (`?d=`): a hash of the device and the room, 16 to 64 hex digits. */
export const tagOk = (d: string | null): boolean => !!d && /^[0-9a-f]{16,64}$/.test(d);
