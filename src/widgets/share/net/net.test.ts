/**
 * 受け渡しの通信（P4g）: 鍵と絵文字、この端末の持ち物、ペアリング、送る・預ける・受け取る、解除、書き出しに入らないこと.
 * 2つの Dashboard を、メモリの中の中継（relay/src/share.ts の RoomCore、`test-relay.ts`）でつなぐ。WebRTC は使わない。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { Dashboard } from '../../../app/store/store';
import { memoryStore } from '../../../app/store/persist';
import { toastTexts } from '../../../app/runtime/test-fixtures';
import { WIDGET_DATA } from '../../index';
import { commitOf, derivePair, newEcdh, pairCode, pairRoomOf, SAS_EMOJI, seal, tagOf, unseal } from './crypto';
import { forgetPeer, netSend, pairDiffer, pairSame, pairStart, pairStop, resetNetDeps, setNetDeps, setShareConf, shareNet, startShareNet } from './hub';
import { readItem } from './link';
import { PAIR_TEXT } from './pairing';
import { CONF_KEY, guessDevice, memoryConfStore, memoryPeerStore, readConf, readPeer, relayBase, storageConfStore } from './store';
import { fakeRelay, settle, type FakeRelay } from './test-relay';
import type { ChannelLike } from './hub';
import { resultOf } from '../transport';

afterEach(() => { resetNetDeps(); });

describe('鍵と確認の絵文字（crypto.ts）', () => {
  it('2台は同じ鍵・部屋・4つの絵文字になる。鍵は取り出せない', async () => {
    const a = await newEcdh();
    const b = await newEcdh();
    const sa = await derivePair(a, b.pub);
    const sb = await derivePair(b, a.pub);
    if (!sa || !sb) throw new Error('derive');
    expect(sa.room).toBe(sb.room);
    expect(sa.room).toMatch(/^[0-9a-f]{64}$/);
    expect(sa.sas).toEqual(sb.sas);
    expect(sa.sas).toHaveLength(4);
    expect(sa.sas.every(i => SAS_EMOJI[i] !== undefined)).toBe(true);
    expect(sa.key.extractable).toBe(false);
    const c = await seal(sa.key, { hello: 'world' });
    expect(await unseal(sb.key, c)).toEqual({ hello: 'world' });
    // A changed ciphertext is refused (the character put in must differ from the one it replaces).
    const bad = c.slice(0, -2) + (c.at(-2) === 'A' ? 'B' : 'A') + c.slice(-1);
    expect(bad).not.toBe(c);
    expect(await unseal(sb.key, bad)).toBeNull();
    // Another pair cannot read it.
    const e = await newEcdh();
    const se = await derivePair(e, b.pub);
    expect(se && await unseal(se.key, c)).toBeNull();
    expect(await derivePair(a, 'not-a-key')).toBeNull();
  });
  it('コードは6桁、部屋と印はハッシュ（コードや ID をそのまま中継に渡さない）', async () => {
    const codes = Array.from({ length: 50 }, () => pairCode());
    expect(codes.every(c => /^\d{6}$/.test(c))).toBe(true);
    const room = await pairRoomOf('123456');
    expect(room).toMatch(/^[0-9a-f]{64}$/);
    expect(room).not.toContain('123456');
    expect(await tagOf('a'.repeat(32), room)).toMatch(/^[0-9a-f]{32}$/);
    expect(await tagOf('a'.repeat(32), room)).not.toBe(await tagOf('b'.repeat(32), room));
    expect(await commitOf('x')).toBe(await commitOf('x'));
  });
});

describe('この端末の持ち物（store.ts）', () => {
  it('名前は端末から、中継の URL は https（この端末だけ http の localhost）', () => {
    expect(guessDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toEqual({ type: 'phone', name: 'iPhone' });
    expect(guessDevice('Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile')).toEqual({ type: 'phone', name: 'Android' });
    expect(guessDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)').type).toBe('pc');
    expect(relayBase('https://r.example.dev/x/')).toBe('https://r.example.dev/x');
    expect(relayBase('http://localhost:8787')).toBe('http://localhost:8787');
    expect(relayBase('http://r.example.dev')).toBeNull();
    expect(relayBase('https://u:p@r.example.dev')).toBeNull();
    expect(relayBase('wss://relay.example.jp/v1')).toBeNull();
    expect(relayBase('')).toBeNull();
    const c = readConf({ id: 'x', name: '  ', relay: 5, recvAuto: 'no' }, 'iPhone');
    expect(c).toMatchObject({ name: 'iPhone', relay: '', recvAuto: true });
    expect(c.id).toMatch(/^[0-9a-f]{32}$/);
  });
  it('設定は localStorage の lgd.rt:share（保存データの区画とは別）。ほかのタブの変更を読み直す', () => {
    const map = new Map<string, string>();
    const ls = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };
    const hs: ((e: StorageEvent) => void)[] = [];
    const ev = { addEventListener: (_: string, h: EventListener) => { hs.push(h); }, removeEventListener: () => {} };
    const st = storageConfStore(ls, 'Macintosh', ev);
    const c = st.load();
    expect(JSON.parse(map.get(CONF_KEY) ?? '{}')).toMatchObject({ id: c.id, name: 'Mac' });
    st.save({ ...c, name: '仕事用Mac' });
    expect(st.load().name).toBe('仕事用Mac');
    let n = 0;
    st.watch?.(() => { n++; });
    hs.forEach((h) => { h({ key: CONF_KEY } as StorageEvent); h({ key: 'other' } as StorageEvent); });
    expect(n).toBe(1);
  });
  it('保存した端末の形を確かめる（鍵が CryptoKey でなければ捨てる）', async () => {
    const a = await newEcdh();
    const b = await newEcdh();
    const s = await derivePair(a, b.pub);
    const ok = { id: 'a'.repeat(32), n: 'iPhone', type: 'phone', room: 'b'.repeat(64), key: s?.key, at: 1, last: 2 };
    expect(readPeer(ok)).toMatchObject({ id: ok.id, n: 'iPhone' });
    expect(readPeer({ ...ok, key: 'raw' })).toBeNull();
    expect(readPeer({ ...ok, room: 'x' })).toBeNull();
  });
  it('受け取ったものの形（古いもの・形の違うもの・画像でない画像は捨てる）', () => {
    const now = 1_000_000_000_000;
    expect(readItem({ k: 'item', kind: 'text', text: 'a', t: now }, now)).toEqual({ kind: 'text', text: 'a' });
    expect(readItem({ k: 'item', kind: 'text', text: 'a', t: now - 26 * 3600_000 }, now)).toBeNull();
    expect(readItem({ k: 'item', kind: 'img', text: '', img: 'javascript:x', t: now }, now)).toBeNull();
    expect(readItem({ k: 'item', kind: 'img', text: '', img: 'data:image/jpeg;base64,AAAA', name: 'a.jpg', t: now }, now)).toMatchObject({ kind: 'img', name: 'a.jpg' });
    expect(readItem({ k: 'bye', t: now }, now)).toBe('bye');
    expect(readItem({ k: 'item', kind: 'exe', text: 'a', t: now }, now)).toBeNull();
  });
});

type Side = { d: Dashboard; got: { text: string; dev: string; via: string }[]; gone: string[]; stop: () => void; peers: ReturnType<typeof memoryPeerStore> };
function side(relay: FakeRelay, name: string, ua: string, ownRelay = true): Side {
  const peers = memoryPeerStore();
  setNetDeps({ net: relay.host(), conf: memoryConfStore({ name, relay: ownRelay ? relay.base : '' }), peers, channel: null, ua });
  const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA });
  shareNet(d);
  const s: Side = { d, got: [], gone: [], stop: () => {}, peers };
  s.stop = startShareNet(d, () => true, () => () => {}, (x, dev, via) => { s.got.push({ text: x.text, dev, via }); }, (n) => { s.gone.push(n); });
  return s;
}
async function pair(a: Side, b: Side): Promise<void> {
  pairStart(a.d, 'show');
  await settle();
  const code = shareNet(a.d).pair.code;
  pairStart(b.d, 'enter', code);
  await settle();
  pairSame(a.d);
  await settle();
  pairSame(b.d);
  await settle();
}

describe('ペアリング（pairing.ts）と送受信（link.ts・hub.ts）', () => {
  it('コード → 同じ絵文字 → 両方で「同じ」で、組ごとの鍵で保存する', async () => {
    const relay = fakeRelay();
    const a = side(relay, 'MacBook', 'Macintosh');
    const b = side(relay, 'iPhone', 'iPhone');
    pairStart(a.d, 'show');
    await settle();
    const pa = shareNet(a.d).pair;
    expect(pa).toMatchObject({ mode: 'show', st: 'wait' });
    expect(pa.code).toMatch(/^\d{6}$/);
    pairStart(b.d, 'enter', pa.code);
    await settle();
    const pb = shareNet(b.d).pair;
    expect([pa.st, pb.st]).toEqual(['sas', 'sas']);
    expect(pa.sas).toEqual(pb.sas);
    expect([pa.other, pb.other]).toEqual(['iPhone', 'MacBook']);
    pairSame(a.d);
    await settle();
    expect(pa.st).toBe('mine');
    expect(shareNet(a.d).peers).toEqual([]);
    pairSame(b.d);
    await settle();
    expect([pa.st, pb.st]).toEqual(['done', 'done']);
    expect(shareNet(a.d).peers.map(p => [p.n, p.type])).toEqual([['iPhone', 'phone']]);
    expect(shareNet(b.d).peers.map(p => [p.n, p.type])).toEqual([['MacBook', 'pc']]);
    expect(toastTexts(a.d)).toContain('「iPhone」とつながりました');
    // Same room and a key that cannot be taken out, on both.
    const ka = [...a.peers.map.values()][0];
    const kb = [...b.peers.map.values()][0];
    expect(ka?.room).toBe(kb?.room);
    expect(ka?.key.extractable).toBe(false);
    // The pairing room is gone; the link room has both devices.
    await settle();
    expect(shareNet(a.d).peers[0]?.on).toBe(true);
    expect(shareNet(b.d).peers[0]?.on).toBe(true);
    a.stop(); b.stop();
  });

  it('「違う」なら両方でやめて、何も保存しない', async () => {
    const relay = fakeRelay();
    const a = side(relay, 'MacBook', 'Macintosh');
    const b = side(relay, 'iPhone', 'iPhone');
    pairStart(a.d, 'show');
    await settle();
    pairStart(b.d, 'enter', shareNet(a.d).pair.code);
    await settle();
    pairDiffer(b.d);
    await settle();
    expect(shareNet(b.d).pair).toMatchObject({ st: 'fail', msg: PAIR_TEXT.differ });
    expect(shareNet(a.d).pair).toMatchObject({ st: 'fail', msg: PAIR_TEXT.theyDiffer });
    expect([a.peers.map.size, b.peers.map.size]).toEqual([0, 0]);
    a.stop(); b.stop();
  });

  it('ペアリングのリンクの中継（中継の無い端末）: そのペアリングだけに使い、つながったときだけ保存する（レビュー 2026-12-22）', async () => {
    const relay = fakeRelay();
    const a = side(relay, 'MacBook', 'Macintosh');
    const b = side(relay, 'iPhone', 'iPhone', false);
    pairStart(a.d, 'show');
    await settle();
    pairStart(b.d, 'enter', shareNet(a.d).pair.code, relay.base);
    await settle();
    expect(shareNet(b.d).pair.st).toBe('sas');
    expect(shareNet(b.d).conf.relay).toBe('');
    pairDiffer(b.d);
    await settle();
    expect(shareNet(b.d).conf.relay).toBe('');
    pairStart(a.d, 'show');
    await settle();
    pairStart(b.d, 'enter', shareNet(a.d).pair.code, relay.base);
    await settle();
    pairSame(a.d);
    pairSame(b.d);
    await settle();
    expect(shareNet(b.d).pair.st).toBe('done');
    expect(shareNet(b.d).conf.relay).toBe(relay.base);
    await settle();
    expect(shareNet(b.d).peers[0]?.on).toBe(true);
    a.stop(); b.stop();
  });

  it('シートを閉じたらやめる。中継の URL が無ければコードを作らない', async () => {
    const relay = fakeRelay();
    const a = side(relay, 'MacBook', 'Macintosh');
    pairStart(a.d, 'show');
    await settle();
    // Only the pairing room (no paired device yet, so no link).
    expect(relay.open()).toBe(1);
    pairStop(a.d);
    await settle();
    expect(shareNet(a.d).pair.st).toBe('off');
    expect(relay.open()).toBe(0);
    setShareConf(a.d, { relay: '' });
    pairStart(a.d, 'show');
    expect(shareNet(a.d).pair).toMatchObject({ st: 'off', code: '' });
    a.stop();
  });

  it('相手が開いていれば中継で届く。閉じていれば預かり、開いたら届く（受け取りの知らせで消す）', async () => {
    const relay = fakeRelay();
    const a = side(relay, 'MacBook', 'Macintosh');
    const b = side(relay, 'iPhone', 'iPhone');
    await pair(a, b);
    const idB = shareNet(a.d).peers[0]?.id ?? '';
    expect(await netSend(a.d, { kind: 'text', text: '駅に着きました' }, [idB])).toEqual({ direct: 0, relay: 1, held: 0, full: 0, fail: 0 });
    await settle();
    expect(b.got).toEqual([{ text: '駅に着きました', dev: 'MacBook', via: '中継' }]);
    // Both ways.
    const idA = shareNet(b.d).peers[0]?.id ?? '';
    await netSend(b.d, { kind: 'url', text: 'https://example.com/a' }, [idA]);
    await settle();
    expect(a.got.map(x => x.text)).toEqual(['https://example.com/a']);
    // B closes: kept by the relay, delivered when B opens again.
    b.stop();
    await settle();
    expect(shareNet(a.d).peers[0]?.on).toBe(false);
    const r = await netSend(a.d, { kind: 'text', text: 'あとで見て' }, [idB]);
    expect(r).toMatchObject({ held: 1 });
    expect(resultOf(r)).toEqual({ ok: true, via: '保管中', held: 1, failed: 0 });
    const linkRoom = [...relay.rooms.entries()].find(([k]) => k.startsWith('link:'))?.[1];
    expect([...(linkRoom?.store.map.keys() ?? [])].some(k => k.startsWith('h:'))).toBe(true);
    // What the relay keeps is ciphertext only.
    expect(JSON.stringify([...(linkRoom?.store.map.values() ?? [])])).not.toContain('あとで見て');
    b.stop = startShareNet(b.d, () => true, () => () => {}, (x, dev, via) => { b.got.push({ text: x.text, dev, via }); }, (n) => { b.gone.push(n); });
    await settle();
    expect(b.got.at(-1)).toEqual({ text: 'あとで見て', dev: 'MacBook', via: '中継' });
    expect([...(linkRoom?.store.map.keys() ?? [])]).toEqual([]);
    // Delivered once (a second join does not repeat it).
    b.stop();
    await settle();
    b.stop = startShareNet(b.d, () => true, () => () => {}, (x, dev, via) => { b.got.push({ text: x.text, dev, via }); }, () => {});
    await settle();
    expect(b.got.filter(x => x.text === 'あとで見て')).toHaveLength(1);
    a.stop(); b.stop();
  });

  it('担当のタブでなければつながない（担当が移ったらつなぐ）', async () => {
    const relay = fakeRelay();
    const a = side(relay, 'MacBook', 'Macintosh');
    const b = side(relay, 'iPhone', 'iPhone');
    await pair(a, b);
    a.stop();
    await settle();
    let owner = false;
    let tell: (() => void) | null = null;
    a.stop = startShareNet(a.d, () => owner, (fn) => { tell = fn; return () => { tell = null; }; }, () => {}, () => {});
    await settle();
    expect(shareNet(b.d).peers[0]?.on).toBe(false);
    owner = true;
    (tell as (() => void) | null)?.();
    await settle();
    expect(shareNet(b.d).peers[0]?.on).toBe(true);
    a.stop(); b.stop();
  });

  it('名前を変えたら相手の一覧の名前も変わる', async () => {
    const relay = fakeRelay();
    const a = side(relay, 'MacBook', 'Macintosh');
    const b = side(relay, 'iPhone', 'iPhone');
    await pair(a, b);
    setShareConf(a.d, { name: '仕事用Mac' });
    await settle();
    expect(shareNet(b.d).peers[0]?.n).toBe('仕事用Mac');
    expect([...b.peers.map.values()][0]?.n).toBe('仕事用Mac');
    a.stop(); b.stop();
  });

  it('解除はその組の鍵だけを消し、相手にも知らせる。ほかの組はそのまま', async () => {
    const relay = fakeRelay();
    const a = side(relay, 'MacBook', 'Macintosh');
    const b = side(relay, 'iPhone', 'iPhone');
    const c = side(relay, 'iPad', 'iPad');
    await pair(a, b);
    await pair(a, c);
    expect(shareNet(a.d).peers.map(p => p.n)).toEqual(['iPhone', 'iPad']);
    const idB = shareNet(a.d).peers.find(p => p.n === 'iPhone')?.id ?? '';
    const roomC = [...a.peers.map.values()].find(p => p.n === 'iPad')?.room;
    expect(await forgetPeer(a.d, idB)).toEqual({ n: 'iPhone', reached: true });
    await settle();
    expect(shareNet(a.d).peers.map(p => p.n)).toEqual(['iPad']);
    expect([...a.peers.map.values()].map(p => p.room)).toEqual([roomC]);
    expect(b.gone).toEqual(['MacBook']);
    expect(shareNet(b.d).peers).toEqual([]);
    expect(b.peers.map.size).toBe(0);
    // Still sends to the other pair.
    await netSend(a.d, { kind: 'text', text: 'まだ届く' }, [shareNet(a.d).peers[0]?.id ?? '']);
    await settle();
    expect(c.got.map(x => x.text)).toEqual(['まだ届く']);
    // The notice cannot go (no relay here): said so, so the other device is unpaired there too (review 2026-12-22).
    const idC = shareNet(a.d).peers[0]?.id ?? '';
    setShareConf(a.d, { relay: '' });
    await settle();
    expect(await forgetPeer(a.d, idC)).toEqual({ n: 'iPad', reached: false });
    a.stop(); b.stop(); c.stop();
  });

  it('鍵・部屋・中継の URL・この端末の ID は書き出しに入らない', async () => {
    const relay = fakeRelay();
    const a = side(relay, 'MacBook', 'Macintosh');
    const b = side(relay, 'iPhone', 'iPhone');
    await pair(a, b);
    const p = [...a.peers.map.values()][0];
    const json = a.d.exportJson();
    for (const s of [p?.room ?? 'x', p?.id ?? 'x', relay.base, shareNet(a.d).conf.id, 'iPhone']) expect(json).not.toContain(s);
    a.stop(); b.stop();
  });

  it('つながらない端末には送れない（fail）。中継が落ちたら「オフライン」', async () => {
    const relay = fakeRelay();
    const a = side(relay, 'MacBook', 'Macintosh');
    const b = side(relay, 'iPhone', 'iPhone');
    await pair(a, b);
    expect(await netSend(a.d, { kind: 'text', text: 'x' }, ['f'.repeat(32)])).toMatchObject({ fail: 1 });
    expect(resultOf({ direct: 0, relay: 0, held: 0, full: 0, fail: 1 })).toEqual({ ok: false, reason: 'failed' });
    expect(resultOf({ direct: 0, relay: 0, held: 0, full: 1, fail: 0 })).toEqual({ ok: false, reason: 'full' });
    expect(resultOf({ direct: 1, relay: 1, held: 0, full: 0, fail: 1 })).toEqual({ ok: true, via: '中継', held: 0, failed: 1 });
    expect(resultOf({ direct: 2, relay: 0, held: 0, full: 0, fail: 0 })).toEqual({ ok: true, via: '直接', held: 0, failed: 0 });
    relay.drop();
    await settle();
    expect(shareNet(a.d).peers[0]?.on).toBe(false);
    a.stop(); b.stop();
  });

  it('担当でないタブの「送る」は担当のタブが送る（BroadcastChannel）。接続の点も担当のタブから写す', async () => {
    const relay = fakeRelay();
    const a = side(relay, 'MacBook', 'Macintosh');
    const b = side(relay, 'iPhone', 'iPhone');
    await pair(a, b);
    a.stop();
    await settle();
    // Two tabs of A: the same device settings and paired devices, a channel between them.
    const bus = new Set<ChannelLike>();
    const chan = (): ChannelLike => {
      const c: ChannelLike = {
        postMessage: (m) => { for (const o of bus) if (o !== c) queueMicrotask(() => { o.onmessage?.({ data: structuredClone(m) }); }); },
        onmessage: null,
        close: () => { bus.delete(c); },
      };
      bus.add(c);
      return c;
    };
    const conf = memoryConfStore({ ...shareNet(a.d).conf });
    const tab = (owner: boolean): Side => {
      setNetDeps({ net: relay.host(), conf, peers: a.peers, channel: chan, ua: 'Macintosh' });
      const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA });
      shareNet(d);
      const s: Side = { d, got: [], gone: [], stop: () => {}, peers: a.peers };
      s.stop = startShareNet(d, () => owner, () => () => {}, (x, dev, via) => { s.got.push({ text: x.text, dev, via }); }, () => {});
      return s;
    };
    const t1 = tab(true);
    const t2 = tab(false);
    await settle();
    expect(shareNet(t2.d).peers[0]?.on).toBe(true);
    const idB = shareNet(t2.d).peers[0]?.id ?? '';
    expect(await netSend(t2.d, { kind: 'text', text: '別のタブから' }, [idB])).toMatchObject({ relay: 1 });
    await settle();
    expect(b.got.at(-1)).toMatchObject({ text: '別のタブから', dev: 'MacBook' });
    // Only the tab in charge is in the room.
    expect(t2.got).toEqual([]);
    t1.stop(); t2.stop(); b.stop();
  });
});
