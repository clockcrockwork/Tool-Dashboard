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
  listeners: ((e: PopStateEvent) => void)[] = [];
  /** go() does nothing (a sandbox that refuses) */
  deaf = false;
  history: BackWindow['history'];
  constructor() {
    const h = {
      pushState: (st: unknown): void => { this.entries = this.entries.slice(0, this.at + 1).concat([st]); this.at++; },
      replaceState: (st: unknown): void => { this.entries[this.at] = st; },
      go: (n?: number): void => { if (!this.deaf) setTimeout(() => { this.move(n ?? 0); }, 0); },
    };
    Object.defineProperty(h, 'state', { get: () => this.entries[this.at] });
    this.history = h as unknown as BackWindow['history'];
  }
  addEventListener(_t: 'popstate', fn: (e: PopStateEvent) => void): void { this.listeners.push(fn); }
  removeEventListener(_t: 'popstate', fn: (e: PopStateEvent) => void): void { this.listeners = this.listeners.filter(f => f !== fn); }
  /** The user presses back (-1) or forward (+1). */
  move(n: number): void {
    const to = Math.max(0, Math.min(this.entries.length - 1, this.at + n));
    if (to === this.at) return;
    this.at = to;
    const e = { state: this.entries[to] } as PopStateEvent;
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
