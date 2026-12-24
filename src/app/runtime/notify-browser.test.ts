/**
 * OS の通知の出し方（`BROWSER_NOTIFY`、2026-12-24）: スマホは Service Worker から、PC はページから。どちらもだめなら出せなかったと言う。
 * 設定パネルの案内（`notifyHelp`）と「通知を試す」（`tryNotify`）.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from '../store/store';
import { memoryStore } from '../store/persist';
import { WIDGET_DATA } from '../../widgets';
import {
  BROWSER_NOTIFY, VEILED_BODY, VEILED_TAG, VEILED_TITLE, askNotify, notifyAskOf, notifyHelp, requestNotify, resetNotifyApi, tryNotify,
} from './notify';
import { BROWSER_PERMS } from './permission';
import { fakeNotify, runDash, toastTexts } from './test-fixtures';

type Shown = { title: string; body: string; tag: string; renotify?: boolean; close: () => void };
/** A browser: `page` = `new Notification()` works, `worker` = an active Service Worker, `keepsTag` = false like Safari. */
function browser(o: { ua: string; coarse?: boolean; app?: boolean; page: boolean; worker: boolean; keepsTag?: boolean }) {
  const byPage: string[] = [];
  const list: Shown[] = [];
  class PageNotification {
    static permission = 'granted';
    constructor(title: string) { if (!o.page) throw new TypeError('Illegal constructor'); byPage.push(title); }
    addEventListener(): void { /* not used */ }
    close(): void { byPage.push('closed'); }
  }
  const reg = {
    active: {}, scope: 'https://dash.example.com/',
    showNotification: (title: string, opt: { body: string; tag: string; renotify?: boolean }) => {
      const n: Shown = { title, body: opt.body, tag: o.keepsTag === false ? '' : opt.tag, ...(opt.renotify ? { renotify: true } : {}), close: () => { list.splice(list.indexOf(n), 1); } };
      list.push(n);
      return Promise.resolve();
    },
    getNotifications: () => Promise.resolve([...list]),
  };
  const matchMedia = (q: string) => ({ matches: q.includes('coarse') ? !!o.coarse : q.includes('standalone') ? !!o.app : false });
  vi.stubGlobal('window', { Notification: PageNotification, matchMedia });
  vi.stubGlobal('navigator', { userAgent: o.ua, maxTouchPoints: 0, serviceWorker: { getRegistration: () => Promise.resolve(o.worker ? reg : undefined) } });
  return { byPage, list };
}
const ANDROID = 'Mozilla/5.0 (Linux; Android 16) Chrome/157.0 Mobile';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X)';
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/157.0';

afterEach(() => { vi.unstubAllGlobals(); resetNotifyApi(); });

describe('BROWSER_NOTIFY', () => {
  it('Android: Service Worker から出し、同じ tag のものを閉じる', async () => {
    const b = browser({ ua: ANDROID, coarse: true, page: false, worker: true });
    expect(await BROWSER_NOTIFY.show('アラーム', '07:00', 'lgd-a')).toBe(true);
    await BROWSER_NOTIFY.show('ポモドーロ完了', '', 'lgd-b');
    expect(b.list.map(n => n.title)).toEqual(['アラーム', 'ポモドーロ完了']);
    BROWSER_NOTIFY.close?.('lgd-a');
    await vi.waitFor(() => { expect(b.list.map(n => n.title)).toEqual(['ポモドーロ完了']); });
    expect(b.byPage).toEqual([]);
  });
  it('iPhone のホーム画面アプリ: tag が残らなくても、文で見つけて閉じる。出す途中に閉じても残らない', async () => {
    const b = browser({ ua: IPHONE, coarse: true, app: true, page: false, worker: true, keepsTag: false });
    void BROWSER_NOTIFY.show('予定', '14:00 レビュー', 'lgd-c');
    void BROWSER_NOTIFY.show('アラーム', '07:00', 'lgd-d');
    BROWSER_NOTIFY.close?.('lgd-c');
    await vi.waitFor(() => { expect(b.list.map(n => n.title)).toEqual(['アラーム']); });
  });
  it('PC: 今までどおりページから出す。ページから出せなければ Service Worker、どちらも無ければ false', async () => {
    const pc = browser({ ua: PC, page: true, worker: true });
    expect(await BROWSER_NOTIFY.show('アラーム', '', 'lgd-e')).toBe(true);
    BROWSER_NOTIFY.close?.('lgd-e');
    expect(pc.byPage).toEqual(['アラーム', 'closed']);
    expect(pc.list).toEqual([]);
    const only = browser({ ua: PC, page: false, worker: true });
    expect(await BROWSER_NOTIFY.show('アラーム', '', 'lgd-f')).toBe(true);
    expect(only.list).toHaveLength(1);
    browser({ ua: ANDROID, coarse: true, page: false, worker: false });
    expect(await BROWSER_NOTIFY.show('アラーム', '', 'lgd-g')).toBe(false);
  });
});

describe('前に開いていたページが出した通知（レビュー 2026-12-24）', () => {
  it.each([true, false])('中身を隠したら閉じる。このページの分と、伏せた通知・試しの通知は残す（tag が残る: %s）', async (keepsTag) => {
    const b = browser({ ua: ANDROID, coarse: true, page: false, worker: true, keepsTag });
    const old = (title: string, body: string, tag: string) => { const n: Shown = { title, body, tag: keepsTag ? tag : '', close: () => { b.list.splice(b.list.indexOf(n), 1); } }; b.list.push(n); };
    old('予定', '14:00 レビュー', 'lgd-agenda:agenda:1');
    old(VEILED_TITLE, VEILED_BODY, VEILED_TAG);
    old('通知のテスト', 'この端末で通知を出せます', 'lgd-try');
    await BROWSER_NOTIFY.show('アラーム', '07:00', 'lgd-alarm:alarm:0:2');
    BROWSER_NOTIFY.closeOld?.();
    await vi.waitFor(() => { expect(b.list.map(n => n.title)).toEqual([VEILED_TITLE, '通知のテスト', 'アラーム']); });
  });
  it('閉じるのは、知らせる種類が隠れたとき（はじめから隠れているときは開いたとき）だけ', async () => {
    vi.useFakeTimers();
    const f = fakeNotify('granted');
    const r = runDash();
    expect(f.oldClosed).toBe(0);
    r.d.setG('veil', true); // 予定は既定で隠す種類
    expect(f.oldClosed).toBe(1);
    r.d.setCfg('memo', 'veil', true);
    r.d.setCfg('agenda', 'lead', '5分前');
    expect(f.oldClosed).toBe(1);
    r.d.setCfg('alarm', 'veil', true);
    expect(f.oldClosed).toBe(2);
    const store = r.store;
    await vi.advanceTimersByTimeAsync(2000);
    r.stop();
    const again = runDash(store);
    expect(f.oldClosed).toBe(3);
    again.stop();
    vi.useRealTimers();
  });
  it('同じ tag の2回目も鳴らす（renotify）', async () => {
    const b = browser({ ua: ANDROID, coarse: true, page: false, worker: true });
    await BROWSER_NOTIFY.show(VEILED_TITLE, VEILED_BODY, VEILED_TAG);
    expect(b.list[0]?.renotify).toBe(true);
  });
});

describe('設定パネルの案内', () => {
  beforeEach(() => { vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) }); });
  const make = (): Dashboard => new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA });

  it('まだ・許可済み・断られた・仕組みが無い（iPhone の Safari はホーム画面に置く案内）', () => {
    const f = fakeNotify('default');
    expect(notifyHelp('android').act).toEqual({ kind: 'ask', label: '通知を許可' });
    f.perm = 'granted';
    expect(notifyHelp('app')).toEqual({ text: '', act: { kind: 'try', label: '通知を試す' } });
    f.perm = 'denied';
    expect(notifyHelp('pc').text).toContain('アドレスバー');
    expect(notifyHelp('app').text).toContain('端末の設定');
    fakeNotify(null);
    expect(notifyHelp('ios').text).toContain('ホーム画面に追加');
    expect(notifyHelp('pc').text).toBe('このブラウザでは通知を出せません。画面の中だけで知らせます');
  });
  it('許可の確認を選ばずに閉じたら言う。断られたら文が変わるので言わない', async () => {
    const f = fakeNotify('default');
    f.answer = 'default';
    const d = make();
    expect(await requestNotify(d)).toBe('no');
    expect(toastTexts(d).join()).toContain('通知は許可されませんでした');
    f.answer = 'denied';
    const d2 = make();
    await requestNotify(d2);
    expect(toastTexts(d2)).toEqual([]);
  });
  it('設定パネルで許可したら、開いているお願いのカードも閉じて、待っていた操作を続ける', async () => {
    const f = fakeNotify('default');
    f.answer = 'granted';
    const d = make();
    const go = vi.fn();
    askNotify(d, 'pomo', {}, go);
    askNotify(d, 'alarm', {});
    expect(notifyAskOf(d, 'pomo')).toBe('ask');
    await requestNotify(d);
    expect([notifyAskOf(d, 'pomo'), notifyAskOf(d, 'alarm')]).toEqual([null, null]);
    expect(go).toHaveBeenCalledTimes(1);
  });
  it('「通知を試す」は出せたかどうかを言い分ける', async () => {
    const f = fakeNotify('granted');
    const d = make();
    await tryNotify(d);
    expect(f.shown.map(s => s.title)).toEqual(['通知のテスト']);
    expect(toastTexts(d).join()).toContain('通知を1つ出しました');
    resetNotifyApi();
    browser({ ua: ANDROID, coarse: true, page: false, worker: false });
    const d2 = make();
    await tryNotify(d2);
    expect(toastTexts(d2).join()).toContain('通知を出せませんでした');
  });
});

it('端末の設定で許可が変わったら、画面がまた見えたときに読み直す（change が来ないブラウザ）', () => {
  let see: (() => void) | null = null;
  vi.stubGlobal('document', { hidden: false, addEventListener: (t: string, fn: () => void) => { if (t === 'visibilitychange') see = fn; }, removeEventListener: () => { see = null; } });
  const N = { permission: 'default' };
  vi.stubGlobal('window', { Notification: N, matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('navigator', {});
  const got: string[] = [];
  const off = BROWSER_PERMS.watch('notify', (s) => { got.push(s); });
  N.permission = 'granted';
  (see as (() => void) | null)?.();
  expect(got).toEqual(['granted']);
  off();
  expect(see).toBeNull();
});
