/**
 * 受け渡しの中継（relay/src/share.ts）: 部屋の中の決まり（相手の有無・シグナリング・運ぶ・預かる・24時間・上限）と、道・許すオリジン.
 */
import { describe, expect, it } from 'vitest';
import { handle } from './src/relay';
import { RoomCore, SHARE_LIMITS, iceServersOf, roomOf, type RoomStore, type Sock } from './src/share';

function memStore(): RoomStore & { map: Map<string, unknown>; alarm: number | null } {
  const map = new Map<string, unknown>();
  const st = {
    map, alarm: null as number | null,
    get: (k: string) => Promise.resolve(map.get(k)),
    put: (k: string, v: unknown) => { map.set(k, v); return Promise.resolve(); },
    delete: (ks: string[]) => { for (const k of ks) map.delete(k); return Promise.resolve(); },
    list: (p: string) => Promise.resolve(new Map([...map].filter(([k]) => k.startsWith(p)).sort(([a], [b]) => a.localeCompare(b)))),
    setAlarm: (at: number) => { st.alarm = at; return Promise.resolve(); },
  };
  return st;
}

function room(kind: 'link' | 'pair' = 'link') {
  const socks: (Sock & { got: Record<string, unknown>[]; closed: string })[] = [];
  const store = memStore();
  let now = 1_000_000;
  const core = new RoomCore(kind, store, () => socks, () => now);
  const add = async (tag: string) => {
    const s = { tag, got: [] as Record<string, unknown>[], closed: '', send: (x: string) => { s.got.push(JSON.parse(x) as Record<string, unknown>); }, close: (_c: number, r: string) => { s.closed = r; } };
    socks.push(s);
    await core.join(s);
    return s;
  };
  const remove = (s: Sock) => { socks.splice(socks.indexOf(s as never), 1); core.leave(s); };
  return { core, store, add, remove, tick: (ms: number) => { now += ms; } };
}

describe('受け渡しの部屋', () => {
  it('相手の端末が居るかを知らせる（同じ端末のほかのタブは相手と数えない）', async () => {
    const r = room();
    const a = await r.add('aaaa');
    expect(a.got).toEqual([{ t: 'here', on: false }]);
    const a2 = await r.add('aaaa');
    expect(a2.got).toEqual([{ t: 'here', on: false }]);
    const b = await r.add('bbbb');
    expect(b.got[0]).toEqual({ t: 'here', on: true });
    expect(a.got.at(-1)).toEqual({ t: 'peer', on: true });
    r.remove(b);
    expect(a.got.at(-1)).toEqual({ t: 'peer', on: false });
  });

  it('シグナリングは相手にだけ渡し、残さない', async () => {
    const r = room();
    const a = await r.add('aaaa');
    const b = await r.add('bbbb');
    await r.core.message(a, JSON.stringify({ t: 'sig', c: 'xyz' }));
    expect(b.got.at(-1)).toEqual({ t: 'sig', c: 'xyz' });
    expect(a.got.at(-1)).toEqual({ t: 'peer', on: true });
    expect(r.store.map.size).toBe(0);
  });

  it('相手が居れば運ぶ。居なければ預かり、来たら渡す。受け取りの知らせで消す', async () => {
    const r = room();
    const a = await r.add('aaaa');
    const b = await r.add('bbbb');
    await r.core.message(a, JSON.stringify({ t: 'msg', id: 'm1', c: 'secret' }));
    expect(b.got.at(-1)).toEqual({ t: 'msg', id: 'm1', c: 'secret' });
    expect(a.got.at(-1)).toEqual({ t: 'ok', id: 'm1', held: false });
    // Kept until the other device says it has it.
    expect(r.store.map.size).toBeGreaterThan(0);
    await r.core.message(b, JSON.stringify({ t: 'ack', id: 'm1' }));
    expect(r.store.map.size).toBe(0);

    r.remove(b);
    const big = 'x'.repeat(SHARE_LIMITS.part * 2 + 5);
    await r.core.message(a, JSON.stringify({ t: 'msg', id: 'm2', c: big }));
    expect(a.got.at(-1)).toEqual({ t: 'ok', id: 'm2', held: true });
    expect(r.store.alarm).toBe(1_000_000 + SHARE_LIMITS.heldMs);
    // The sender's own other tab does not get it back.
    const a2 = await r.add('aaaa');
    expect(a2.got.some(x => x.t === 'msg')).toBe(false);

    const b2 = await r.add('bbbb');
    expect(b2.got.find(x => x.t === 'msg')).toEqual({ t: 'msg', id: 'm2', c: big, held: true });
    await r.core.message(b2, JSON.stringify({ t: 'ack', id: 'm2' }));
    expect(r.store.map.size).toBe(0);
  });

  it('相手の窓口が半分切れていて取りこぼしても、つなぎ直したときに渡す（レビュー 2026-12-22）', async () => {
    const r = room();
    const a = await r.add('aaaa');
    const b = await r.add('bbbb');
    // The phone's screen went off: its socket takes nothing, and the relay does not know yet.
    b.send = () => {};
    await r.core.message(a, JSON.stringify({ t: 'msg', id: 'lost', c: 'secret' }));
    expect(a.got.at(-1)).toEqual({ t: 'ok', id: 'lost', held: false });
    r.remove(b);
    const b2 = await r.add('bbbb');
    expect(b2.got.find(x => x.t === 'msg')).toEqual({ t: 'msg', id: 'lost', c: 'secret', held: true });
    await r.core.message(b2, JSON.stringify({ t: 'ack', id: 'lost' }));
    expect(r.store.map.size).toBe(0);
  });

  it('預かりは24時間まで。数と大きさの上限を超えたら断る', async () => {
    const r = room();
    const a = await r.add('aaaa');
    await r.core.message(a, JSON.stringify({ t: 'msg', id: 'old', c: 'x' }));
    r.tick(SHARE_LIMITS.heldMs + 1);
    const b = await r.add('bbbb');
    expect(b.got.some(x => x.t === 'msg')).toBe(false);
    expect(r.store.map.size).toBe(0);
    r.remove(b);

    for (let i = 0; i < SHARE_LIMITS.heldCount; i++) await r.core.message(a, JSON.stringify({ t: 'msg', id: 'n' + String(i), c: 'y' }));
    await r.core.message(a, JSON.stringify({ t: 'msg', id: 'over', c: 'y' }));
    expect(a.got.at(-1)).toEqual({ t: 'err', id: 'over', why: 'full' });
    await r.core.message(a, JSON.stringify({ t: 'msg', id: 'huge', c: 'z'.repeat(SHARE_LIMITS.msg + 1) }));
    expect(a.got.at(-1)).toEqual({ t: 'err', id: 'huge', why: 'large' });
  });

  it('ペアリングの部屋は2つまで、預かりなし', async () => {
    const r = room('pair');
    const a = await r.add('a1a1');
    await r.add('b1b1');
    const c = await r.add('c1c1');
    expect(c.closed).toBe('full');
    await r.core.message(a, JSON.stringify({ t: 'msg', id: 'm', c: 'x' }));
    expect(r.store.map.size).toBe(0);
  });
});

describe('受け渡しの道', () => {
  const ORIGIN = 'https://dash.example.org';
  const ENV = { ALLOWED_ORIGINS: ORIGIN };
  it('部屋の名前は64桁の16進だけ', () => {
    expect(roomOf('/share/link/' + 'a'.repeat(64))).toEqual({ kind: 'link', name: 'a'.repeat(64) });
    expect(roomOf('/share/pair/' + 'b'.repeat(64))?.kind).toBe('pair');
    expect(roomOf('/share/link/xyz')).toBeNull();
  });
  it('STUN は既定で Cloudflare。設定は stun: だけ', () => {
    expect(iceServersOf(undefined)).toEqual([{ urls: ['stun:stun.cloudflare.com:3478'] }]);
    expect(iceServersOf('')).toEqual([{ urls: ['stun:stun.cloudflare.com:3478'] }]);
    expect(iceServersOf('stun:a.example.net:3478, https://evil')).toEqual([{ urls: ['stun:a.example.net:3478'] }]);
  });
  it('許していないページには部屋も STUN も出さない。部屋の設定が無ければ 501', async () => {
    const ws = (origin: string, d = 'f'.repeat(16)) => new Request('https://relay.example.net/share/link/' + 'a'.repeat(64) + '?d=' + d, { headers: { Origin: origin, Upgrade: 'websocket' } });
    expect((await handle(ws('https://evil.example.com'), ENV)).status).toBe(403);
    expect((await handle(new Request('https://relay.example.net/share/ice', { headers: { Origin: 'https://evil.example.com' } }), ENV)).status).toBe(403);
    expect((await handle(ws(ORIGIN), ENV)).status).toBe(501);
    const ice = await handle(new Request('https://relay.example.net/share/ice', { headers: { Origin: ORIGIN } }), ENV);
    expect(await ice.json()).toEqual({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }] });
    let asked = '';
    const ROOMS = { idFromName: (n: string) => n, get: (id: unknown) => ({ fetch: (r: Request) => { asked = String(id) + ' ' + r.url; return Promise.resolve(new Response(null, { status: 200 })); } }) };
    expect((await handle(ws(ORIGIN, 'nothex'), { ...ENV, ROOMS })).status).toBe(400);
    await handle(ws(ORIGIN), { ...ENV, ROOMS });
    expect(asked).toBe('link:' + 'a'.repeat(64) + ' https://room/link?k=link&d=' + 'f'.repeat(16));
  });
});
