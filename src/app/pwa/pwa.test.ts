import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { Dashboard } from '../store/store';
import { memoryStore } from '../store/persist';
import { updGo, updLater, updOpen } from '../store/overlays';
import { CHECK_EVERY_MS, TAKEOVER_WAIT_MS, UPDATED_KEY, applyUpdate, askPersist, startPwa, type PwaHost, type SwContainer, type SwRegistration, type SwWorker } from './pwa';

const T0 = new Date('2026-11-19T10:24:36+09:00').getTime();
const dash = (): Dashboard => { const d = new Dashboard({ store: memoryStore(), dataDefs: {}, now: () => T0, setTimeout: () => 0 }); d.ui.tour = -1; return d; };

class Ev {
  ls = new Map<string, ((e: Event) => void)[]>();
  addEventListener(t: string, fn: (e: Event) => void): void { this.ls.set(t, [...(this.ls.get(t) ?? []), fn]); }
  removeEventListener(t: string, fn: (e: Event) => void): void { this.ls.set(t, (this.ls.get(t) ?? []).filter(f => f !== fn)); }
  emit(t: string): void { (this.ls.get(t) ?? []).forEach(f => { f(new Event(t)); }); }
  count(t: string): number { return (this.ls.get(t) ?? []).length; }
}
class Worker extends Ev implements SwWorker {
  state = 'installing';
  sent: unknown[] = [];
  postMessage(m: unknown): void { this.sent.push(m); }
  to(s: string): void { this.state = s; this.emit('statechange'); }
}
class Reg extends Ev implements SwRegistration {
  waiting: Worker | null = null;
  installing: Worker | null = null;
  updates = 0;
  update(): Promise<unknown> { this.updates++; return Promise.resolve(); }
  /** A new version arrives and finishes installing (it then waits). */
  arrive(): Worker {
    const w = new Worker();
    this.installing = w;
    this.emit('updatefound');
    this.installing = null;
    this.waiting = w;
    w.to('installed');
    return w;
  }
}
class Container extends Ev implements SwContainer {
  controller: { sent: unknown[]; postMessage(m: unknown): void } | null;
  reg = new Reg();
  constructor(controlled: boolean) { super(); this.controller = controlled ? Container.worker() : null; }
  static worker(): { sent: unknown[]; postMessage(m: unknown): void } {
    const sent: unknown[] = [];
    return { sent, postMessage: (m: unknown) => { sent.push(m); } };
  }
  register(): Promise<SwRegistration> { return Promise.resolve(this.reg); }
}

function host(c: Container | null, extra: Partial<Omit<PwaHost, 'win' | 'doc'>> = {}): PwaHost & { reloads: number; store: Map<string, string>; win: Ev; doc: Ev & { visibilityState: string }; t: { now: number } } {
  const store = new Map<string, string>();
  const t = { now: 0 };
  const h = {
    container: c, url: '/sw.js', scope: '/', reloads: 0, store, t,
    reload: () => { h.reloads++; },
    session: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } },
    win: new Ev(),
    doc: Object.assign(new Ev(), { visibilityState: 'visible' }),
    now: () => t.now,
    isApp: false,
    ...extra,
  };
  return h;
}
const flush = async (): Promise<void> => { await Promise.resolve(); await Promise.resolve(); await nextTick(); };

afterEach(() => { vi.useRealTimers(); });

describe('startPwa: 新しい版の帯（実装ガイド 7.2「新しい版が届いたとき」）', () => {
  it('a new version that finished installing shows the band and does not reload by itself', async () => {
    const d = dash();
    const c = new Container(true);
    const h = host(c);
    const stop = startPwa(d, h);
    await flush();
    expect(d.ui.upd).toBe(false);
    c.reg.arrive();
    expect(d.ui.upd).toBe(true);
    expect(updOpen(d)).toBe(true);
    expect(h.reloads).toBe(0);
    stop();
  });

  it('a version already waiting at start shows the band', async () => {
    const d = dash();
    const c = new Container(true);
    c.reg.waiting = new Worker();
    const stop = startPwa(d, host(c));
    await flush();
    expect(d.ui.upd).toBe(true);
    stop();
  });

  it('the first install (no controller yet) is not a new version: no band, also when it takes the page', async () => {
    const d = dash();
    const c = new Container(false);
    const stop = startPwa(d, host(c, { usedFonts: () => ['/assets/a.woff2'] }));
    await flush();
    const w = new Worker();
    c.reg.installing = w;
    c.reg.emit('updatefound');
    w.to('installed');
    c.controller = Container.worker();
    c.emit('controllerchange');
    expect(d.ui.upd).toBe(false);
    // The fonts loaded before it came are handed over (the next offline start has them).
    expect(c.controller.sent).toEqual([{ type: 'keep-fonts', urls: ['/assets/a.woff2'] }]);
    stop();
  });

  it('「再読み込み」 sends skip-waiting, and only the takeover reloads this tab, then 「新しい版にしました」', async () => {
    vi.useFakeTimers();
    const d = dash();
    const c = new Container(true);
    const h = host(c);
    const stop = startPwa(d, h);
    await flush();
    const w = c.reg.arrive();
    updGo(d);
    expect(w.sent).toEqual([{ type: 'skip-waiting' }]);
    expect(h.reloads).toBe(0);
    expect(d.ui.upd).toBe(false);
    c.emit('controllerchange');
    expect(h.reloads).toBe(1);
    await vi.advanceTimersByTimeAsync(TAKEOVER_WAIT_MS * 2);
    expect(h.reloads).toBe(1);
    expect(h.store.get(UPDATED_KEY)).toBe('1');
    stop();
    // After the reload: the toast once.
    const d2 = dash();
    const stop2 = startPwa(d2, h);
    expect(d2.ui.toasts.map(t => t.text)).toContain('新しい版にしました');
    expect(h.store.has(UPDATED_KEY)).toBe(false);
    stop2();
  });

  it('reloads anyway when the new version never takes over', async () => {
    vi.useFakeTimers();
    const d = dash();
    const c = new Container(true);
    const h = host(c);
    const stop = startPwa(d, h);
    await flush();
    c.reg.arrive();
    expect(applyUpdate()).toBe(true);
    await vi.advanceTimersByTimeAsync(TAKEOVER_WAIT_MS);
    expect(h.reloads).toBe(1);
    // The version may still wait: no 「新しい版にしました」 next to the band.
    expect(h.store.has(UPDATED_KEY)).toBe(false);
    stop();
  });

  it('another tab took the new version: this tab (old code) shows the band, and 「再読み込み」 only reloads', async () => {
    const d = dash();
    const c = new Container(true);
    const h = host(c);
    const stop = startPwa(d, h);
    await flush();
    c.emit('controllerchange');
    expect(d.ui.upd).toBe(true);
    expect(h.reloads).toBe(0);
    updGo(d);
    expect(h.reloads).toBe(1);
    expect(h.store.get(UPDATED_KEY)).toBe('1');
    stop();
  });

  it('a part of the old version that is gone (vite:preloadError) shows the band again, also after 「あとで」', async () => {
    const d = dash();
    const c = new Container(true);
    const h = host(c);
    const stop = startPwa(d, h);
    await flush();
    c.reg.arrive();
    updLater(d);
    expect(updOpen(d)).toBe(false);
    // The part that failed was the front view being opened (一時利用): it closes, so its scrim does not take the band's tap.
    Object.assign(d.ui, { panel: 'add' });
    d.openWidget('calc');
    Object.assign(d.ui, { ret: 'add' });
    expect(d.ui.big).toBe('calc');
    h.win.emit('vite:preloadError');
    expect(updOpen(d)).toBe(true);
    // Back to the board, not to the sheet it was opened from (its scrim covers the band too).
    expect(d.ui).toMatchObject({ big: null, temp: null, ret: null, panel: 'none' });
    updGo(d);
    expect(c.reg.waiting?.sent).toEqual([{ type: 'skip-waiting' }]);
    stop();
    expect(h.win.count('vite:preloadError')).toBe(0);
    // Without a waiting version (the new one is active already): the band, and 「再読み込み」 reloads.
    const d2 = dash();
    const h2 = host(new Container(true));
    const stop2 = startPwa(d2, h2);
    await flush();
    h2.win.emit('vite:preloadError');
    expect(updOpen(d2)).toBe(true);
    updGo(d2);
    expect(h2.reloads).toBe(1);
    stop2();
  });

  it('「あとで」 hides the band for this launch; without a real new version 「再読み込み」 stays the sample', async () => {
    const d = dash();
    const c = new Container(true);
    const h = host(c);
    const stop = startPwa(d, h);
    await flush();
    c.reg.arrive();
    updLater(d);
    expect(updOpen(d)).toBe(false);
    stop();
    // No service worker (development, the display test): the band is the prototype's sample.
    const d2 = dash();
    const stop2 = startPwa(d2, host(null));
    d2.ui.upd = true;
    updGo(d2);
    expect(d2.ui.toasts.map(t => t.text)).toContain('新しい版にしました（見本）');
    stop2();
  });

  it('looks for a new version when the page is seen again or back online, at most once an hour (idle)', async () => {
    const d = dash();
    const c = new Container(true);
    const h = host(c);
    const stop = startPwa(d, h);
    await flush();
    h.doc.emit('visibilitychange');
    h.win.emit('online');
    expect(c.reg.updates).toBe(0);
    h.t.now = CHECK_EVERY_MS;
    h.doc.visibilityState = 'hidden';
    h.doc.emit('visibilitychange');
    expect(c.reg.updates).toBe(0);
    h.doc.visibilityState = 'visible';
    h.doc.emit('visibilitychange');
    h.win.emit('online');
    expect(c.reg.updates).toBe(1);
    stop();
    expect(h.doc.count('visibilitychange')).toBe(0);
    expect(h.win.count('online')).toBe(0);
    expect(c.count('controllerchange')).toBe(0);
  });
});

describe('askPersist: 保存の永続化（実装ガイド 7.2「保存」）', () => {
  it('asks only when opened as an app, and not again when already persisted', async () => {
    const persist = vi.fn(() => Promise.resolve(true));
    expect(await askPersist({ isApp: false, storage: { persist, persisted: () => Promise.resolve(false) } })).toBeNull();
    expect(persist).not.toHaveBeenCalled();
    expect(await askPersist({ isApp: true, storage: { persist, persisted: () => Promise.resolve(true) } })).toBe(true);
    expect(persist).not.toHaveBeenCalled();
    expect(await askPersist({ isApp: true, storage: { persist, persisted: () => Promise.resolve(false) } })).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
    expect(await askPersist({ isApp: true, storage: undefined })).toBeNull();
  });
});

describe('アプリのバッジ（実装ガイド 7.2「未読の数」）', () => {
  it('shows the unread count and clears it at 0', async () => {
    const d = dash();
    const n = ref(2);
    const calls: string[] = [];
    const badge = { set: (k: number) => { calls.push('set ' + String(k)); return Promise.resolve(); }, clear: () => { calls.push('clear'); return Promise.resolve(); } };
    const stop = startPwa(d, host(null, { badge }), { unread: () => n.value });
    n.value = 0;
    await nextTick();
    expect(calls).toEqual(['set 2', 'clear']);
    stop();
  });
});
