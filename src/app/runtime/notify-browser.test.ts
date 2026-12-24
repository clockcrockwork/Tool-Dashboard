/**
 * OS の通知の出し方（`BROWSER_NOTIFY`、2026-12-24）: スマホは Service Worker から、PC はページから。どちらもだめなら出せなかったと言う。
 * 設定パネルの案内（`notifyHelp`）と「通知を試す」（`tryNotify`）.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from '../store/store';
import { memoryStore } from '../store/persist';
import { WIDGET_DATA } from '../../widgets';
import { BROWSER_NOTIFY, notifyHelp, resetNotifyApi, tryNotify } from './notify';
import { BROWSER_PERMS } from './permission';
import { fakeNotify, toastTexts } from './test-fixtures';

type Shown = { title: string; body: string; tag: string; close: () => void };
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
    showNotification: (title: string, opt: { body: string; tag: string }) => {
      const n: Shown = { title, body: opt.body, tag: o.keepsTag === false ? '' : opt.tag, close: () => { list.splice(list.indexOf(n), 1); } };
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
