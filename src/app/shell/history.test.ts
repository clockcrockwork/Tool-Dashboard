import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { Dashboard } from '../store/store';
import { memoryStore } from '../store/persist';
import { levelOf, syncBackHistory, type BackWindow } from './history';

const T0 = Date.parse('2026-11-19T10:24:36+09:00');
function dash(): Dashboard {
  const d = new Dashboard({ store: memoryStore(), dataDefs: {}, now: () => T0, setTimeout: () => 0 });
  d.ui.tour = -1;
  return d;
}

/** A session history in memory: pushState drops the forward entries, go() moves later and fires popstate (as browsers do). */
class FakeWindow implements BackWindow {
  entries: unknown[] = [null];
  at = 0;
  listeners: ((e: Event) => void)[] = [];
  /** other listeners (click / keydown before the first user action) */
  other = new Map<string, ((e: Event) => void)[]>();
  navigator: { userActivation: { hasBeenActive: boolean } };
  /** go() does nothing (a sandbox that refuses) */
  deaf = false;
  history: BackWindow['history'];
  constructor(active = true) {
    this.navigator = { userActivation: { hasBeenActive: active } };
    const h = {
      pushState: (st: unknown): void => { this.entries = this.entries.slice(0, this.at + 1).concat([st]); this.at++; },
      replaceState: (st: unknown): void => { this.entries[this.at] = st; },
      go: (n?: number): void => { if (!this.deaf) setTimeout(() => { this.move(n ?? 0); }, 0); },
    };
    Object.defineProperty(h, 'state', { get: () => this.entries[this.at] });
    this.history = h as unknown as BackWindow['history'];
  }
  addEventListener(t: string, fn: (e: Event) => void): void {
    if (t === 'popstate') this.listeners.push(fn);
    else this.other.set(t, [...(this.other.get(t) ?? []), fn]);
  }
  removeEventListener(t: string, fn: (e: Event) => void): void {
    if (t === 'popstate') this.listeners = this.listeners.filter(f => f !== fn);
    else this.other.set(t, (this.other.get(t) ?? []).filter(f => f !== fn));
  }
  /** The user clicks somewhere (the first user action). */
  fire(t: string, activates = true): void {
    if (activates) this.navigator.userActivation.hasBeenActive = true;
    (this.other.get(t) ?? []).forEach(f => { f(new Event(t)); });
  }
  /** The user presses back (-1) or forward (+1). */
  move(n: number): void {
    const to = Math.max(0, Math.min(this.entries.length - 1, this.at + n));
    if (to === this.at) return;
    this.at = to;
    const e = { state: this.entries[to] } as unknown as Event;
    this.listeners.forEach(f => { f(e); });
  }
  get level(): number { return levelOf(this.history.state); }
}

/** Lets the watcher run and the browser answer go(). */
async function settle(): Promise<void> {
  await nextTick();
  await vi.advanceTimersByTimeAsync(5);
  await nextTick();
}

afterEach(() => { vi.useRealTimers(); });

describe('syncBackHistory (仕様書 7章: 戻るで1枚ずつ閉じる、画面上で閉じたら履歴も戻す)', () => {
  it('pushes one entry a layer and the back closes the top one only', async () => {
    vi.useFakeTimers();
    const d = dash();
    const w = new FakeWindow();
    const stop = syncBackHistory(d, w);
    d.openPanel('global');
    await settle();
    d.openPanel('help');
    await settle();
    expect(w.entries).toHaveLength(3);
    expect(w.level).toBe(2);
    w.move(-1);
    await settle();
    expect(d.ui.panel).toBe('global');
    expect(w.level).toBe(1);
    w.move(-1);
    await settle();
    expect(d.ui.panel).toBe('none');
    expect(w.at).toBe(0);
    stop();
  });

  it('closing on the screen goes back the same number of entries (× closes two)', async () => {
    vi.useFakeTimers();
    const d = dash();
    const w = new FakeWindow();
    const stop = syncBackHistory(d, w);
    d.openPanel('global');
    await settle();
    d.openPanel('help');
    await settle();
    d.back(); // 「‹ 設定」
    await settle();
    expect(w.level).toBe(1);
    d.openPanel('help');
    await settle();
    expect(w.level).toBe(2);
    d.closePanel(); // ×
    await settle();
    expect(d.ui.panel).toBe('none');
    expect(w.at).toBe(0);
    expect(w.level).toBe(0);
    stop();
  });

  it('several layers opened at once (設定 from the widget menu: edit mode + sheet) push as many entries', async () => {
    vi.useFakeTimers();
    const d = dash();
    const w = new FakeWindow();
    const stop = syncBackHistory(d, w);
    Object.assign(d.ui, { edit: true, sel: 'todo', panel: 'widget' });
    await settle();
    expect(w.level).toBe(2);
    w.move(-1);
    await settle();
    expect(d.ui).toMatchObject({ panel: 'none', edit: true });
    w.move(-1);
    await settle();
    expect(d.ui.edit).toBe(false);
    stop();
  });

  it('forward to a layer that is gone goes back again and opens nothing', async () => {
    vi.useFakeTimers();
    const d = dash();
    const w = new FakeWindow();
    const stop = syncBackHistory(d, w);
    d.openPanel('global');
    await settle();
    w.move(-1);
    await settle();
    expect(d.ui.panel).toBe('none');
    w.move(1);
    await settle();
    expect(d.ui.panel).toBe('none');
    expect(w.at).toBe(0);
    stop();
  });

  it('a back across two entries at once closes two layers', async () => {
    vi.useFakeTimers();
    const d = dash();
    const w = new FakeWindow();
    const stop = syncBackHistory(d, w);
    d.openPanel('global');
    d.openPanel('help');
    await settle();
    w.move(-2);
    await settle();
    expect(d.ui.panel).toBe('none');
    expect(w.at).toBe(0);
    stop();
  });

  it('a dialog closes as キャンセル on back', async () => {
    vi.useFakeTimers();
    const d = dash();
    const w = new FakeWindow();
    const stop = syncBackHistory(d, w);
    let cancelled = 0;
    d.openPanel('global');
    d.ui.dlg = { title: 'x', msg: '', two: true, okLabel: 'ok', onCancel: () => { cancelled++; } };
    await settle();
    expect(w.level).toBe(2);
    w.move(-1);
    await settle();
    expect(d.ui.dlg).toBeNull();
    expect(cancelled).toBe(1);
    expect(d.ui.panel).toBe('global');
    stop();
  });

  it('after a reload the entry of an earlier load counts as the page, and the URL state is kept', async () => {
    vi.useFakeTimers();
    const d = dash();
    const w = new FakeWindow();
    w.entries = [null, { lgdBack: 1, other: 'x' }];
    w.at = 1;
    const stop = syncBackHistory(d, w);
    expect(w.history.state).toEqual({ lgdBack: 0, other: 'x' });
    d.openPanel('global');
    await settle();
    expect(w.history.state).toEqual({ lgdBack: 1, other: 'x' });
    stop();
  });

  it('a browser that never answers go() does not stop the sync for good', async () => {
    vi.useFakeTimers();
    const d = dash();
    const w = new FakeWindow();
    const stop = syncBackHistory(d, w);
    d.openPanel('global');
    await settle();
    w.deaf = true;
    d.closePanel();
    await settle();
    await vi.advanceTimersByTimeAsync(1100);
    w.deaf = false;
    // It stopped waiting: it reads where the history stands (still the sheet's entry) and keeps counting from there.
    d.openPanel('global');
    await settle();
    expect(w.level).toBe(1);
    d.closePanel();
    await settle();
    expect(w.at).toBe(0);
    stop();
  });

  it('pushes nothing before the first user action (Chrome skips entries added without one), then pushes what is open', async () => {
    vi.useFakeTimers();
    const d = dash();
    d.ui.tour = 0; // the first-visit tour is open at load
    const w = new FakeWindow(false);
    const stop = syncBackHistory(d, w);
    await settle();
    expect(w.entries).toHaveLength(1);
    w.fire('keydown', false); // Esc-like: not a user action for the browser
    await settle();
    expect(w.entries).toHaveLength(1);
    w.fire('keydown'); // e.g. Tab: the tour stays open
    await settle();
    expect(w.entries).toHaveLength(2);
    expect(w.level).toBe(1);
    w.move(-1);
    await settle();
    expect(d.ui.tour).toBe(-1);
    expect(w.at).toBe(0);
    expect(w.other.get('click')).toHaveLength(0);
    stop();
  });

  it('a first click that closes the tour pushes nothing', async () => {
    vi.useFakeTimers();
    const d = dash();
    d.ui.tour = 0;
    const w = new FakeWindow(false);
    const stop = syncBackHistory(d, w);
    await settle();
    w.fire('click');
    d.back(); // the click's own handler (スキップ) runs before the deferred push
    await settle();
    expect(w.entries).toHaveLength(1);
    d.openPanel('global');
    await settle();
    expect(w.level).toBe(1);
    stop();
  });

  it('stops listening when stopped', async () => {
    vi.useFakeTimers();
    const d = dash();
    const w = new FakeWindow();
    const stop = syncBackHistory(d, w);
    stop();
    expect(w.listeners).toHaveLength(0);
    d.openPanel('global');
    await settle();
    expect(w.entries).toHaveLength(1);
  });
});
