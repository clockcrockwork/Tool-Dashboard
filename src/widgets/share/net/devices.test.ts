/**
 * 「端末をつなぐ」シートの計算（devices.ts）と、共有の受け口（target.ts）.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { encode } from 'uqr';
import { Dashboard } from '../../../app/store/store';
import { memoryStore } from '../../../app/store/persist';
import { toastTexts } from '../../../app/runtime/test-fixtures';
import { WIDGET_DATA } from '../../index';
import { MEMO_ID } from '../../memo/append';
import { draft, SHARE_ID } from '../status';
import { cacheSharedIn, offerSharedIn, sharedText, takeSharedIn, type SharedIn } from '../target';
import { devCountText, pairLink, peerStatus, qrOf, readPairLink, takePairLink } from './devices';
import { resetNetDeps, setNetDeps, shareNet } from './hub';
import { memoryConfStore, memoryPeerStore } from './store';
import { PAIR_TEXT } from './pairing';

const make = (): Dashboard => new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA });
afterEach(() => { resetNetDeps(); vi.unstubAllGlobals(); });

describe('端末をつなぐ（devices.ts）', () => {
  it('QR は本物（uqr）で、ページの URL にコードと中継を # のあとに付ける（サーバーに送られない）', () => {
    const link = pairLink('https://me.example/app/?x=1#old', '123456', 'https://relay.example.dev');
    expect(link).toBe('https://me.example/app/?x=1#pair=123456&relay=https%3A%2F%2Frelay.example.dev');
    const q = qrOf(link);
    expect(q.size).toBe(encode(link, { ecc: 'M', border: 0 }).size);
    expect(q.d).toMatch(/^M\d+ \d+h1v1h-1z/);
    expect(readPairLink('#pair=123456&relay=https%3A%2F%2Frelay.example.dev')).toEqual({ code: '123456', relay: 'https://relay.example.dev' });
    // A relay that is not https is dropped (the code alone is still read); not a code: not a pairing link.
    expect(readPairLink('#pair=123456&relay=http%3A%2F%2Fevil.example')).toEqual({ code: '123456', relay: '' });
    expect(readPairLink('#pair=12345')).toBeNull();
    expect(readPairLink('#other')).toBeNull();
  });
  it('QR から開いた: 端末をつなぐのコード入力へ。始める前に聞き、リンクの中継は保存しない（レビュー 2026-12-22）', () => {
    setNetDeps({ net: null, conf: memoryConfStore(), peers: memoryPeerStore(), channel: null, ua: '' });
    const d = make();
    expect(takePairLink(d, '#pair=123456&relay=https%3A%2F%2Frelay.example.dev')).toBe(true);
    expect(d.ui.panel).toBe('devices');
    expect(shareNet(d).pair).toMatchObject({ mode: 'enter', code: '123456', st: 'off' });
    expect(d.ui.dlg?.title).toBe('中継サーバー「relay.example.dev」を使ってペアリングしますか？');
    expect(d.ui.dlg?.msg).toContain('人から送られたリンクならキャンセルしてください');
    // Not saved by opening the link, nor by cancelling.
    expect(shareNet(d).conf.relay).toBe('');
    d.dialogCancel();
    expect(shareNet(d).conf.relay).toBe('');
    // Already has a relay: its own is used and kept; still asked.
    setNetDeps({ net: null, conf: memoryConfStore({ relay: 'https://mine.example.dev' }), peers: memoryPeerStore(), channel: null, ua: '' });
    const d2 = make();
    takePairLink(d2, '#pair=123456&relay=https%3A%2F%2Frelay.example.dev');
    expect(d2.ui.dlg?.title).toBe('コード「123 456」の端末とペアリングしますか？');
    expect(shareNet(d2).conf.relay).toBe('https://mine.example.dev');
    // No relay anywhere: the code is filled in and the sheet says a relay is needed (nothing to ask).
    setNetDeps({ net: null, conf: memoryConfStore(), peers: memoryPeerStore(), channel: null, ua: '' });
    const d3 = make();
    takePairLink(d3, '#pair=123456');
    expect(d3.ui.dlg).toBeFalsy();
    expect(shareNet(d3).pair.msg).toBe(PAIR_TEXT.noRelay);
    expect(takePairLink(make(), '#nothing')).toBe(false);
  });
  it('接続の文: 「N台とつながっています」「N台・オフライン」「未接続」、行の「接続中」「オフライン・3時間前」', () => {
    const now = 10 * 3600_000;
    const p = (on: boolean, last = 0) => ({ id: 'x', n: 'iPhone', type: 'phone' as const, on, last });
    expect(devCountText([])).toBe('未接続');
    expect(devCountText([p(true), p(false)])).toBe('1台とつながっています');
    expect(devCountText([p(false), p(false)])).toBe('2台・オフライン');
    expect(peerStatus(p(true), now)).toBe('接続中');
    expect(peerStatus(p(false, now - 3 * 3600_000), now)).toBe('オフライン・3時間前');
    expect(peerStatus(p(false), now)).toBe('オフライン');
  });
});

describe('共有の受け口（target.ts）', () => {
  const x = (o: Partial<SharedIn>): SharedIn => ({ title: '', text: '', url: '', name: '', img: null, ...o });
  it('文: URL があれば URL、題と文が違えば題も（同じものは1回）', () => {
    expect(sharedText(x({ title: '記事', url: 'https://example.com/a' }))).toBe('記事\nhttps://example.com/a');
    expect(sharedText(x({ text: '読んで https://example.com/a', url: 'https://example.com/a' }))).toBe('読んで https://example.com/a');
    expect(sharedText(x({ title: 'a', text: 'a' }))).toBe('a');
  });
  it('入れ先を選ぶ: 受け渡しで送る（入力欄に入れて開く）／メモに入れる／キャンセル', () => {
    const d = make();
    offerSharedIn(d, x({ title: '記事', url: 'https://example.com/a' }));
    expect(d.ui.dlg).toMatchObject({ title: '共有されたものをどこに入れますか？', okLabel: '受け渡しで送る', alt: { label: 'メモに入れる' } });
    d.dialogOk();
    expect(draft.get(d, SHARE_ID)).toBe('記事\nhttps://example.com/a');
    offerSharedIn(d, x({ text: 'メモして' }));
    d.dialogAlt();
    expect(d.dataOf<{ text: string }>(MEMO_ID).text).toContain('メモして');
    expect(d.ui.dlg).toBeNull();
    offerSharedIn(d, x({ text: 'やめる' }));
    d.dialogCancel();
    expect(d.dataOf<{ text: string }>(MEMO_ID).text).not.toContain('やめる');
    // An image alone: no memo choice.
    offerSharedIn(d, x({ img: new Blob(['x'], { type: 'image/png' }), name: 'a.png' }));
    expect(d.ui.dlg?.alt).toBeUndefined();
    expect(d.ui.dlg?.msg).toContain('画像「a.png」');
  });
  it('?share-target=1 で開いた: 置いたものを読んで消し、アドレスから外す。無ければ知らせる', async () => {
    const d = make();
    const hist = { replaceState: vi.fn() };
    const loc = { search: '?share-target=1&x=2', pathname: '/app/', hash: '', href: 'https://me.example/app/?share-target=1&x=2' };
    const take = vi.fn(() => Promise.resolve(x({ text: 'hello' })));
    expect(await takeSharedIn(d, loc, hist, { take })).toBe(true);
    expect(hist.replaceState).toHaveBeenCalledWith(null, '', '/app/?x=2');
    expect(d.ui.dlg?.msg).toContain('「hello」');
    d.dialogCancel();
    expect(await takeSharedIn(d, loc, hist, { take: () => Promise.resolve(null) })).toBe(true);
    expect(toastTexts(d)).toContain('共有されたものを読めませんでした');
    expect(await takeSharedIn(d, { ...loc, search: '' }, hist, { take })).toBe(false);
  });
  it('Service Worker が置いた Cache Storage を読む（読んだら消す）', async () => {
    const store = new Map<string, Response>();
    const cache = { match: (u: string) => Promise.resolve(store.get(u)?.clone()) };
    const caches = { open: () => Promise.resolve(cache), delete: vi.fn(() => { store.clear(); return Promise.resolve(true); }) };
    store.set('https://me.example/app/__share-in/meta', new Response(JSON.stringify({ title: 't', text: 'x'.repeat(5000), url: '', name: 'p.png', img: true })));
    store.set('https://me.example/app/__share-in/img', new Response(new Blob(['png'], { type: 'image/png' })));
    const src = cacheSharedIn(caches as unknown as CacheStorage, 'https://me.example/app/?share-target=1');
    const got = await src.take();
    expect(got?.text).toHaveLength(4000);
    expect(got?.name).toBe('p.png');
    expect(await got?.img?.text()).toBe('png');
    expect(caches.delete).toHaveBeenCalledWith('lgd-share-in');
    expect(await src.take()).toBeNull();
  });
});
