import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore, widgetKey } from '../../app/store/persist';
import { REGISTRY } from '../../app/registry/registry';
import { WIDGET_DATA } from '../index';
import { permCover, resetPermBrowser } from '../../app/runtime/permission';
import { fakePerms, toastTexts } from '../../app/runtime/test-fixtures';
import { addClip, clipRows, undoAddClip } from './clip';
import { CLIP_LEN, CLIP_MAX, clipData, initialClips, type ClipData, type ClipItem } from './data';
import { resetClipDevice, setClipDevice } from './device';
import { CLIP_SECRET, clipAdd, clipCopy, clipSend, clipsOf } from './status';
import { listOf } from '../share/status';
import { reloadPeers, resetNetDeps } from '../share/net/hub';
import { useTestPeers } from '../share/net/test-peers';
import { pwOf, pwRegen } from '../pass/status';
import { isSecret, rememberSecret, SCAN_MAX, SECRET_MAX, SUBSTR_MIN } from '../shared/secrets';

const make = (store = memoryStore()): Dashboard => new Dashboard({ store, dataDefs: WIDGET_DATA });
const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const items = (n: number): ClipItem[] => Array.from({ length: n }, (_, i) => ({ id: n - i, t: 'x' + String(n - i) }));

type Fake = { text: string; canRead: boolean; canWrite: boolean; reads: number; written: string[] };
function fakeClip(): Fake {
  const f: Fake = { text: 'コピーした文', canRead: true, canWrite: true, reads: 0, written: [] };
  setClipDevice({
    read: () => { f.reads++; return f.canRead ? Promise.resolve(f.text) : Promise.reject(new Error('NotAllowedError')); },
  });
  // Writing goes through the one copy entry (`copyText`), which uses the browser clipboard.
  vi.stubGlobal('navigator', { clipboard: { writeText: (t: string) => { if (!f.canWrite) return Promise.reject(new Error('no')); f.written.push(t); return Promise.resolve(); } } });
  return f;
}

afterEach(() => { resetClipDevice(); resetNetDeps(); resetPermBrowser(); vi.unstubAllGlobals(); });

describe('クリップボード履歴の記録', () => {
  it('initial rows are the prototype ones; registry: 人前では隠す on, clipboard permission', () => {
    expect(initialClips().items.map(x => x.t)).toEqual(['#2f6f9f', 'https://example.com/docs', 'npm run dev', 'ありがとうございます。']);
    expect(REGISTRY.clip).toMatchObject({ priv: true, perm: ['clipboard'], states: ['perm'], run: 'none' });
  });
  it('sanitize: drops bad rows, duplicates and empty text; cuts to 120 characters and 20 rows', () => {
    const long = '😀'.repeat(130);
    const raw = { items: [{ id: 1, t: long }, { id: 1, t: 'dup' }, { id: 2, t: '' }, { id: 'x', t: 'a' }, { id: 3.5, t: 'b' }, null, { id: 4, t: 7 }, ...items(30).map(x => ({ ...x, id: x.id + 10 }))], more: 1 };
    const s = clipData.sanitize(raw, 0);
    expect(s?.items).toHaveLength(CLIP_MAX);
    expect(Array.from(s?.items[0]?.t ?? '')).toHaveLength(CLIP_LEN);
    expect(s?.items.map(x => x.id).slice(0, 2)).toEqual([1, 40]);
    expect(clipData.sanitize(null, 0)).toBeNull();
    expect(clipData.sanitize({ items: 'x' }, 0)).toBeNull();
  });
  it('add: newest first, keeps 20; 元に戻す removes only the added row and brings back the one that fell out', () => {
    const full = items(CLIP_MAX);
    const r = addClip(full, 'new')!;
    expect(r.items).toHaveLength(CLIP_MAX);
    expect(r.items[0]).toEqual({ id: CLIP_MAX + 1, t: 'new' });
    expect(r.dropped).toEqual([full[CLIP_MAX - 1]]);
    // Another add after it stays when the first is undone.
    const r2 = addClip(r.items, 'later')!;
    const back = undoAddClip(r2.items, r.added, r.dropped);
    expect(back.map(x => x.t)).toEqual(['later', ...full.slice(0, CLIP_MAX - 2).map(x => x.t), full[CLIP_MAX - 1]!.t]);
    expect(undoAddClip([{ id: 9, t: 'a' }], r.added, [])).toEqual([{ id: 9, t: 'a' }]);
    expect(addClip([], '')).toBeNull();
    expect(clipRows([{ id: 1, t: 'npm' }])).toEqual([{ id: 1, t: 'npm', aria: 'npm をコピー', sendAl: 'npm を別の端末へ送る' }]);
  });
});

describe('クリップボード履歴の操作', () => {
  it('「今の内容を保存」 asks in the widget first; the browser is read only from 「クリップボードを使う」', async () => {
    const f = fakeClip();
    const perms = fakePerms();
    const d = make();
    clipAdd(d, 'clip');
    expect(f.reads).toBe(0);
    expect(perms.requests.clipboard).toBe(0);
    expect(permCover(d, 'clip')).toMatchObject({ title: 'クリップボードを読みますか？', ok: { label: 'クリップボードを使う' }, alt: { label: 'やめる' } });
    permCover(d, 'clip')?.ok?.fn();
    await flush();
    expect(f.reads).toBe(1);
    expect(perms.requests.clipboard).toBe(0);
    expect(clipsOf(d, 'clip').items[0]?.t).toBe('コピーした文');
    expect(clipsOf(d, 'clip').items).toHaveLength(5);
    expect(toastTexts(d)).toContain('保存しました');
    // Allowed now: the next press reads at once.
    f.text = '2つ目';
    clipAdd(d, 'clip');
    await flush();
    expect(permCover(d, 'clip')).toBeNull();
    expect(clipsOf(d, 'clip').items.map(x => x.t).slice(0, 2)).toEqual(['2つ目', 'コピーした文']);
    // 元に戻す of the first add keeps the second.
    d.ui.toasts.find(t => t.text === '保存しました')?.act?.fn();
    expect(clipsOf(d, 'clip').items.map(x => x.t)).toEqual(['2つ目', ...initialClips().items.map(x => x.t)]);
  });
  it('refused: the refused card with 「もう一度」, nothing saved; empty clipboard says so', async () => {
    const f = fakeClip();
    fakePerms({ clipboard: 'granted' });
    const d = make();
    f.canRead = false;
    clipAdd(d, 'clip');
    await flush();
    expect(permCover(d, 'clip')).toMatchObject({ warn: true, title: 'クリップボードを読めません', ok: { label: 'もう一度' } });
    expect(clipsOf(d, 'clip')).toEqual(initialClips());
    f.canRead = true;
    f.text = '';
    permCover(d, 'clip')?.ok?.fn();
    await flush();
    expect(permCover(d, 'clip')).toBeNull();
    expect(toastTexts(d)).toContain('クリップボードが空です');
    expect(clipsOf(d, 'clip')).toEqual(initialClips());
  });
  it('hidden in public: no card is shown', () => {
    fakeClip();
    fakePerms();
    const d = make();
    d.g.gs.veil = true;
    clipAdd(d, 'clip');
    expect(permCover(d, 'clip')).toBeNull();
  });
  it('copy says 「コピーしました」 only after the clipboard took it; send is not reported as sent', async () => {
    const f = fakeClip();
    const d = make();
    expect(await clipCopy(d, 'npm run dev')).toBe(true);
    expect(f.written).toEqual(['npm run dev']);
    expect(toastTexts(d)).toEqual(['コピーしました']);
    f.canWrite = false;
    expect(await clipCopy(d, 'x')).toBe(false);
    expect(toastTexts(d).at(-1)).toBe('コピーできませんでした');
    // No paired device: nothing is sent, and the toast says how to add one.
    expect(await clipSend(d, 'npm run dev')).toBe(false);
    expect(toastTexts(d).at(-1)).toBe('送り先の端末がありません（「端末をつなぐ」で追加）');
    // Two paired devices, no transport (tests): the row goes to 受け渡し as 「未送信」 and nothing says it was sent.
    useTestPeers(Date.now());
    const d2 = make();
    await reloadPeers(d2);
    expect(await clipSend(d2, 'npm run dev')).toBe(true);
    expect(toastTexts(d2).at(-1)).toBe('受け渡しの送信は準備中です。一覧に「未送信」で残しました');
    expect(toastTexts(d2).join()).not.toContain('送りました');
    expect(listOf(d2, 'share')[0]).toMatchObject({ dir: 'out', kind: 'text', text: 'npm run dev', dev: '2台', via: '未送信' });
  });
  it('saved and restored (round trip, 記録の版 dv 1)', async () => {
    const store = memoryStore();
    const d = make(store);
    const scope = effectScope();
    const stop = scope.run(() => d.start());
    d.setData<ClipData>('clip', { items: [{ id: 3, t: 'abc' }] });
    await nextTick();
    expect(JSON.parse(store.get(widgetKey('clip')) ?? '{}')).toMatchObject({ data: { items: [{ id: 3, t: 'abc' }] }, dv: 1 });
    expect(clipsOf(make(store), 'clip')).toEqual({ items: [{ id: 3, t: 'abc' }] });
    stop?.();
    scope.stop();
  });
});

describe('クリップボード履歴: 保存の確かめ（レビュー 2026-12-04 #27）', () => {
  /** A store whose writes fail while `full` is set (quota). */
  const fullStore = (): { store: ReturnType<typeof memoryStore>; full: { on: boolean } } => {
    const store = memoryStore();
    const full = { on: false };
    const set = store.set.bind(store);
    store.set = (k, v) => { if (full.on) throw Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' }); set(k, v); };
    return { store, full };
  };
  it('「保存しました」 only after the store took it; otherwise the row stays shown and says it is not saved yet', async () => {
    const f = fakeClip();
    fakePerms({ clipboard: 'granted' });
    const { store, full } = fullStore();
    const d = make(store);
    const scope = effectScope();
    scope.run(() => d.start());
    full.on = true;
    clipAdd(d, 'clip');
    await flush();
    expect(clipsOf(d, 'clip').items[0]?.t).toBe('コピーした文');
    expect(toastTexts(d)).not.toContain('保存しました');
    expect(toastTexts(d)).not.toContain('容量がいっぱいで保存できません');
    const warn = d.ui.toasts.find(t => t.text === '一覧に置きましたが、容量がいっぱいでまだ保存できていません');
    expect(warn).toMatchObject({ kind: 'warn', act: { label: 'ファイルに保存' } });
    expect(store.get(widgetKey('clip')) ?? '').not.toContain('コピーした文');
    // Room again: the next add saves both.
    full.on = false;
    f.text = '2つ目';
    clipAdd(d, 'clip');
    await flush();
    expect(toastTexts(d)).toContain('保存しました');
    expect(store.get(widgetKey('clip'))).toContain('コピーした文');
    expect(store.get(widgetKey('clip'))).toContain('2つ目');
    scope.stop();
  });
  it('a generated password asks before it is saved; 「キャンセル」 saves nothing, 「保存する」 saves it', async () => {
    const f = fakeClip();
    fakePerms({ clipboard: 'granted' });
    const d = make();
    const dlg = () => d.ui.dlg;
    const pw = pwOf(d, 'pass').pw;
    expect(pw).toHaveLength(16);
    f.text = pw;
    clipAdd(d, 'clip');
    await flush();
    expect(d.ui.dlg).toMatchObject({ title: CLIP_SECRET.title, two: true, okLabel: '保存する' });
    expect(clipsOf(d, 'clip').items.map(x => x.t)).not.toContain(pw);
    d.ui.dlg = null;
    expect(clipsOf(d, 'clip').items.map(x => x.t)).not.toContain(pw);
    clipAdd(d, 'clip');
    await flush();
    dlg()?.onOk?.();
    expect(clipsOf(d, 'clip').items[0]?.t).toBe(pw);
    // An earlier password (made again since) and one with spaces around are still known; other text is not asked about.
    pwRegen(d, 'pass');
    expect(isSecret(d, pw)).toBe(true);
    expect(isSecret(d, ' ' + pw + '\n')).toBe(true);
    f.text = 'ふつうの文';
    d.ui.dlg = null;
    clipAdd(d, 'clip');
    await flush();
    expect(dlg()).toBeNull();
    expect(clipsOf(d, 'clip').items[0]?.t).toBe('ふつうの文');
  });
  it('fingerprints only, per Dashboard, newest 20; nothing reaches the saved sections or the export', () => {
    const d = make();
    for (let i = 0; i < SECRET_MAX + 1; i++) rememberSecret(d, 'pw' + String(i));
    expect(isSecret(d, 'pw0')).toBe(false);
    expect(isSecret(d, 'pw1')).toBe(true);
    expect(isSecret(make(), 'pw1')).toBe(false);
    expect(d.exportJson()).not.toContain('pw1');
  });
  it('copied together with other text (ID: foo / PW: …): still asked; short ones only as the whole text (review 2026-12-05 #27)', () => {
    const d = make();
    const pw = 'Xq7!mK2#vR9p';
    rememberSecret(d, pw);
    expect(isSecret(d, 'ID: foo / PW: ' + pw)).toBe(true);
    expect(isSecret(d, pw + '\nメモ')).toBe(true);
    // Changed in one place: not the same any more (a limit, documented in secrets.ts).
    expect(isSecret(d, 'ID: foo / PW: ' + pw.slice(0, -1) + 'x')).toBe(false);
    // Under SUBSTR_MIN characters: only the whole text (「abc」 inside other words is not asked about).
    rememberSecret(d, 'abc1');
    expect(SUBSTR_MIN).toBe(8);
    expect(isSecret(d, 'abc1')).toBe(true);
    expect(isSecret(d, 'xx abc1 yy')).toBe(false);
    // Very long text is compared only as a whole.
    expect(isSecret(d, 'a'.repeat(SCAN_MAX) + pw)).toBe(false);
  });
  it('not shared: another tab (Dashboard) or a reload does not know it (a limit; the fingerprint is not shared on purpose)', () => {
    const store = memoryStore();
    const a = make(store), b = make(store);
    rememberSecret(a, 'Xq7!mK2#vR9p');
    expect(isSecret(b, 'Xq7!mK2#vR9p')).toBe(false);
    expect(JSON.stringify([...store.keys()].map(k => store.get(k)))).not.toContain('Xq7');
  });
});

