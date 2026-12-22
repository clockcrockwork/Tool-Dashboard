import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { createRecords, memoryBackend } from '../../app/store/records';
import { REGISTRY } from '../../app/registry/registry';
import { noticeOpen } from '../../app/store/overlays';
import { permCover, resetPermBrowser } from '../../app/runtime/permission';
import { fakePerms, toastTexts } from '../../app/runtime/test-fixtures';
import { WIDGET_DATA } from '../index';
import { resetClipDevice, setClipDevice } from '../clip/device';
import { shareData } from './data';
import {
  agoText, initialShare, inputHeight, sampleShare, unreadCount, kindOfInput, readShare, requestText, rowView, safeUrl, sendTargets, shareRecord, targetsView, titleOf,
  type ShareItem,
} from './share';
import { PENDING_TRANSPORT, resetShareTransport, setShareTransport } from './transport';
import { reloadPeers, resetNetDeps, setNetDeps, shareNet } from './net/hub';
import { memoryConfStore, memoryPeerStore, type Peer } from './net/store';
import {
  SHARE_PICK_AGAIN, accept, decline, deliver, draft, itemsKey, listOf, markSeen, noticeOf, pasteInto, removeItem, sendDraft, sendFromWidget, setTo, shareRec,
  shareTestDeliver,
} from './status';

const NOW = new Date(2026, 10, 19, 10, 24, 36).getTime();
/** Two paired devices (the keys are not used: nothing is sent over a network here). */
const PEERS: Peer[] = [
  { id: 'd1', n: 'iPhone', type: 'phone', room: 'a'.repeat(64), key: {} as CryptoKey, at: 1, last: NOW },
  { id: 'd2', n: '仕事用PC', type: 'pc', room: 'b'.repeat(64), key: {} as CryptoKey, at: 2, last: NOW - 3 * 3600000 },
];
function dash(backend = memoryBackend(), conf: Parameters<typeof memoryConfStore>[0] = {}) {
  setNetDeps({ net: null, conf: memoryConfStore(conf), peers: memoryPeerStore(PEERS), channel: null, ua: '' });
  const records = createRecords(backend);
  const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, now: () => NOW, records, setTimeout: () => 0 });
  d.g.tourDone = true;
  d.ui.tour = -1;
  return { d, backend, records };
}
async function ready(d: Dashboard): Promise<void> {
  await reloadPeers(d);
  shareRec.ensure(d, 'share');
  await shareRec.ready(d, 'share');
}
const it0 = (o: Partial<ShareItem>): ShareItem => ({ id: 1, dir: 'in', kind: 'text', text: 'a', dev: 'iPhone', via: '直接', t: NOW, seen: true, ...o });

afterEach(() => { resetShareTransport(); resetNetDeps(); resetClipDevice(); resetPermBrowser(); vi.unstubAllGlobals(); });

describe('受け渡し: 計算', () => {
  it('registry: own network (no connection dot), clipboard permission, 人前では隠す on, receive is a watch (P4), one placement', () => {
    expect(REGISTRY.share).toMatchObject({ net: 'own', perm: ['clipboard'], priv: true, run: 'watch', multi: false, vd: true, s: [2, 3] });
  });
  it('rows: titles, meta, actions (the prototype sample)', () => {
    expect(initialShare()).toEqual({ items: [] });
    const [a, b] = sampleShare(NOW).items;
    if (!a || !b) throw new Error('sample');
    expect(rowView(a, NOW)).toMatchObject({ title: 'example.com/recipe/curry', meta: 'iPhoneから・18分前・直接', al: '開く', cls: '' });
    expect(rowView(b, NOW)).toMatchObject({ title: '駅の北口で待ってます', meta: 'iPhoneへ・52分前・直接', al: 'コピー' });
    expect(rowView(it0({ seen: false }), NOW).cls).toBe('new');
    expect(titleOf(it0({ kind: 'img', name: 'IMG.jpg' }))).toBe('IMG.jpg');
    expect(titleOf(it0({ text: '1行目\n2行目' }))).toBe('1行目');
    expect([agoText(NOW, NOW), agoText(NOW, NOW - 3 * 3600000), agoText(NOW, NOW - 2 * 86400000)]).toEqual(['たった今', '3時間前', '2日前']);
  });
  it('targets: all, the paired devices with their dot, the nearby ones (LocalSend only when shown)', () => {
    const devs = [{ id: 'd1', n: 'iPhone', on: true }, { id: 'd2', n: '仕事用PC', on: false }];
    const near = [{ id: 'n1', n: 'Galaxy Tab', tag: 'LocalSend' }, { id: 'n2', n: 'Chrome（Linux）', tag: 'ブラウザ' }];
    expect(targetsView('all', devs, near, false).map(x => [x.n, x.dcls, x.on])).toEqual([['自分の端末すべて', '', true], ['iPhone', 'on', false], ['仕事用PC', '', false], ['Chrome（Linux）', 'on', false]]);
    expect(sendTargets('n1', devs, near).map(x => x.n)).toEqual(['Galaxy Tab']);
    expect(sendTargets('all', devs, near).map(x => x.n)).toEqual(['iPhone', '仕事用PC']);
    // A chosen device that left the list sends to none (never to all; レビュー 2026-12-04 #28).
    expect(sendTargets('gone', devs, near)).toEqual([]);
    expect(requestText(it0({ kind: 'img', dev: 'Galaxy Tab', via: 'LocalSend' }))).toBe('Galaxy Tab（LocalSend）が画像を送ろうとしています');
    expect(requestText(it0({ kind: 'text', dev: 'iPhone', via: '中継' }))).toBe('iPhoneが文を送ろうとしています');
  });
  it('inputs: URL or text, http/https only, the input grows to 96px', () => {
    expect([kindOfInput('https://a.example/x'), kindOfInput('see https://a.example'), kindOfInput('hello')]).toEqual(['url', 'text', 'text']);
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('https://example.com/a')).toBe('https://example.com/a');
    expect([inputHeight('a'), inputHeight('a\nb'), inputHeight('1\n2\n3\n4\n5')]).toEqual([44, 64, 96]);
  });
});

describe('受け渡し: 記録（往復・負 fixture・版・保存しないもの）', () => {
  it('round-trips the list; drops bad rows, duplicates, non-image data URLs and unknown fields; at most 50', () => {
    const l = sampleShare(NOW);
    expect(readShare(structuredClone(shareRecord(l)))).toEqual({ state: 'ok', value: l });
    const r = readShare({ v: 1, key: 'secret', items: [
      it0({ id: 1, img: 'javascript:x' }), it0({ id: 1 }), { ...it0({ id: 2 }), token: 'k' }, { id: 3, dir: 'sideways' },
      ...Array.from({ length: 60 }, (_, i) => it0({ id: 10 + i })),
    ] });
    if (r.state !== 'ok') throw new Error('not read');
    expect(r.value.items).toHaveLength(50);
    expect(r.value.items[0]).not.toHaveProperty('img');
    expect(JSON.stringify(r.value)).not.toContain('token');
    expect(readShare({ v: 9, items: [] })).toEqual({ state: 'locked' });
  });
  it('the last target is the small record in the section; the list goes to the record store', async () => {
    expect(shareData.sanitize({ to: 'd1', extra: 1 }, 0)).toEqual({ to: 'd1' });
    expect(shareData.sanitize({ to: '<x>' }, 0)).toEqual({ to: 'all' });
    const { d, backend, records } = dash();
    await ready(d);
    setTo(d, 'share', 'd1');
    draft.set(d, 'share', '駅に着きました');
    await sendDraft(d, 'share');
    await records.settled();
    expect(d.dataOf<{ to: string }>('share')).toEqual({ to: 'd1' });
    const saved = backend.map.get(itemsKey('share')) as { v: number; items: ShareItem[] };
    expect(saved.v).toBe(1);
    expect(saved.items[0]).toMatchObject({ dir: 'out', text: '駅に着きました', dev: 'iPhone', via: '未送信' });
    expect(saved.items).toHaveLength(1);
    // The draft (input) is not saved anywhere.
    expect(d.exportJson()).not.toContain('駅に着きました');
  });
});

describe('受け渡し: 送る（P4 まで送らない）', () => {
  it('a send is never reported as sent: the row stays 「未送信」 and the toast says sending is not built yet', async () => {
    const { d } = dash();
    await ready(d);
    draft.set(d, 'share', 'https://example.com/a');
    await sendDraft(d, 'share');
    expect(listOf(d, 'share')[0]).toMatchObject({ dir: 'out', kind: 'url', dev: '2台', via: '未送信' });
    expect(draft.get(d, 'share')).toBe('');
    expect(toastTexts(d)).toEqual(['受け渡しの送信は準備中です。一覧に「未送信」で残しました']);
    expect(toastTexts(d).join()).not.toContain('送りました');
    expect(await PENDING_TRANSPORT.send(d, { kind: 'text', text: 'x' }, ['d1'])).toEqual({ ok: false, reason: 'pending' });
  });
  it('a real transport (P4) reports its own result', async () => {
    setShareTransport({ name: 't', send: () => Promise.resolve({ ok: true, via: '中継', held: 1, failed: 0 }) });
    const { d } = dash();
    await ready(d);
    await sendFromWidget(d, 'メモ');
    expect(toastTexts(d)).toEqual(['2台に送りました（1台は相手が開いたら届きます）']);
  });
  it('no device to send to: a warning, the input is kept', async () => {
    const { d } = dash();
    await ready(d);
    shareNet(d).peers = [];
    draft.set(d, 'share', 'x');
    await sendDraft(d, 'share');
    expect(draft.get(d, 'share')).toBe('x');
    expect(toastTexts(d)).toEqual(['送り先の端末がありません（「端末をつなぐ」で追加）']);
  });
  it('the chosen device left the list: nothing is sent (never to all), the input stays, and 「選び直す」 opens the widget', async () => {
    const send = vi.fn(() => Promise.resolve({ ok: true as const, via: '直接', held: 0, failed: 0 }));
    setShareTransport({ name: 't', send });
    const { d } = dash();
    await ready(d);
    setTo(d, 'share', 'd1');
    shareNet(d).peers = shareNet(d).peers.filter(x => x.id !== 'd1');
    draft.set(d, 'share', '駅に着きました');
    await sendDraft(d, 'share');
    expect(send).not.toHaveBeenCalled();
    expect(draft.get(d, 'share')).toBe('駅に着きました');
    expect(listOf(d, 'share')).toEqual([]);
    const t = d.ui.toasts.at(-1);
    expect(t).toMatchObject({ text: SHARE_PICK_AGAIN, kind: 'warn', act: { label: '選び直す' } });
    // From another widget too.
    expect(await sendFromWidget(d, 'メモ')).toBe(false);
    expect(send).not.toHaveBeenCalled();
    // Choosing 自分の端末すべて again sends to the devices still listed.
    setTo(d, 'share', 'all');
    await sendDraft(d, 'share');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('貼り付け reads the clipboard through the shared permission request', async () => {
    fakePerms();
    setClipDevice({ read: () => Promise.resolve('貼った文') });
    const { d } = dash();
    pasteInto(d, 'share');
    expect(permCover(d, 'share')?.title).toBe('クリップボードを読みますか？');
    permCover(d, 'share')?.ok?.fn();
    for (let i = 0; i < 6; i++) await Promise.resolve();
    expect(draft.get(d, 'share')).toBe('貼った文');
  });
  it('「元に戻す」 of a removed row puts back only that row', async () => {
    const { d } = dash();
    await ready(d);
    shareRec.set(d, 'share', sampleShare(NOW));
    removeItem(d, 'share', 1);
    await sendFromWidget(d, 'あと');
    d.ui.toasts.find(x => x.text === '一覧から消しました')?.act?.fn();
    expect(listOf(d, 'share').map(x => x.text)).toEqual(['あと', 'https://example.com/recipe/curry', '駅の北口で待ってます']);
  });
  it('URLs open only with http/https', async () => {
    const open = vi.fn();
    vi.stubGlobal('window', { open });
    const { d } = dash();
    await ready(d);
    const { itemAct } = await import('./status');
    itemAct(d, it0({ kind: 'url', text: 'javascript:alert(1)' }));
    expect(open).not.toHaveBeenCalled();
    expect(toastTexts(d)).toContain('このURLは開けません');
    itemAct(d, it0({ kind: 'url', text: 'https://example.com/x' }));
    expect(open).toHaveBeenCalledWith('https://example.com/x', '_blank', 'noopener');
  });
});

describe('受け渡し: 受け取る（表示テストの見本）と上部の帯', () => {
  it('from a paired device: unread, and the bar when the widget is not shown (×: hidden until something newer)', async () => {
    const { d } = dash();
    d.g.off = { ...d.g.off, share: true };
    await ready(d);
    await deliver(d, 'share', { kind: 'text', text: '駅前の店、19時に予約しました', dev: 'iPhone', via: '直接' });
    expect(listOf(d, 'share')[0]).toMatchObject({ dir: 'in', seen: false });
    expect(d.ui.rcv).toMatchObject({ text: 'iPhoneから文：駅前の店、19時に予約しました', al: 'コピー' });
    expect(noticeOpen(d)).toBe(true);
    d.ui.rcvHide = NOW;
    expect(noticeOpen(d)).toBe(false);
    await deliver(d, 'share', { kind: 'url', text: 'https://example.com/v', dev: '仕事用PC', via: '中継' });
    expect(d.ui.rcv).toMatchObject({ text: '2件届きました', al: '受け渡しを開く' });
  });
  it('from a nearby device: a request card, accept / decline; the bar says 確認', async () => {
    const { d } = dash();
    d.g.off = { ...d.g.off, share: true };
    await ready(d);
    await deliver(d, 'share', { kind: 'img', text: '', name: 'スクリーンショット.png', dev: 'Galaxy Tab', via: 'LocalSend' });
    const req = listOf(d, 'share')[0];
    expect(req).toMatchObject({ pending: true });
    expect(d.ui.rcv).toMatchObject({ text: 'Galaxy Tab（LocalSend）が画像を送ろうとしています', al: '確認' });
    accept(d, 'share', req?.id ?? 0);
    expect(listOf(d, 'share')[0]).toMatchObject({ pending: false, seen: false });
    expect(d.ui.rcv?.al).toBe('見る');
    await deliver(d, 'share', { kind: 'text', text: 'x', dev: 'Galaxy Tab', via: 'LocalSend' });
    decline(d, 'share', listOf(d, 'share')[0]?.id ?? 0);
    expect(toastTexts(d)).toContain('受け取りを断りました');
  });
  it('no bar while the widget is shown; read marks every received row', async () => {
    const { d } = dash();
    d.g.off = {};
    await ready(d);
    d.ui.big = 'share';
    await deliver(d, 'share', { kind: 'text', text: 'x', dev: 'iPhone', via: '直接' });
    expect(noticeOf(d, 'share')).toBeNull();
    markSeen(d, 'share');
    expect(listOf(d, 'share').every(x => x.seen)).toBe(true);
  });
  it('the display test delivers (development builds), and the sheet closes', async () => {
    const { d } = dash();
    d.ui.panel = 'global';
    shareTestDeliver(d, 'near');
    await shareRec.ready(d, 'share');
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(d.ui.panel).toBe('none');
    expect(listOf(d, 'share')[0]).toMatchObject({ dev: 'Galaxy Tab', pending: true });
  });
});

describe('受け渡し: 未読の件数・タブ名・最初は空（利用者の決定 2026-11-30）', () => {
  it('the first list is empty (no sample rows); nothing is written until something changes', async () => {
    const { d, backend } = dash();
    await ready(d);
    expect(listOf(d, 'share')).toEqual([]);
    expect(backend.map.size).toBe(0);
  });
  it('unread: received, not waiting for a confirmation, not seen', () => {
    expect(unreadCount([it0({ seen: false }), it0({ id: 2, seen: false, pending: true }), it0({ id: 3, dir: 'out', seen: false }), it0({ id: 4 })])).toBe(1);
  });
  it('the runner reads saved unread rows at start (before the widget mounts): count for the badge and the title, and the bar', async () => {
    const backend = memoryBackend({ [itemsKey('share')]: { v: 1, items: [it0({ id: 7, seen: false, text: '前から残っている' }), it0({ id: 8, seen: false, kind: 'url', text: 'https://example.com/x' })] } });
    const { d } = dash(backend);
    d.g.off = { ...d.g.off, share: true };
    const { startRuntime } = await import('../../app/runtime/runtime');
    const { WIDGET_RUNNERS } = await import('../index');
    const { unreadTotal, tabTitle } = await import('../../app/store/overlays');
    const stop = startRuntime(d, WIDGET_RUNNERS, { page: { hidden: () => false, onChange: () => () => {} } });
    await shareRec.ready(d, 'share');
    expect(unreadTotal(d)).toBe(2);
    expect(tabTitle('リキッドグラス・ダッシュボード', unreadTotal(d))).toBe('(2) リキッドグラス・ダッシュボード');
    expect(d.ui.rcv).toMatchObject({ text: '2件届きました', al: '受け渡しを開く' });
    markSeen(d, 'share');
    expect(unreadTotal(d)).toBe(0);
    expect(d.ui.rcv).toBeNull();
    stop();
  });
});
