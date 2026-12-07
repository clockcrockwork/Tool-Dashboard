import { describe, expect, it } from 'vitest';
import { THIS_TAB, webLockOwner, type PageLike } from './owner';
import { fakeLocks } from './test-fixtures';

/** A tab's document: in front or not, and its visibilitychange. */
function fakePage(hidden: boolean): PageLike & { show: () => void; hide: () => void } {
  const fns = new Set<() => void>();
  const p = {
    hidden,
    addEventListener: (_t: string, f: () => void) => { fns.add(f); },
    removeEventListener: (_t: string, f: () => void) => { fns.delete(f); },
    show: () => { p.hidden = false; for (const f of [...fns]) f(); },
    hide: () => { p.hidden = true; for (const f of [...fns]) f(); },
  };
  return p as unknown as PageLike & { show: () => void; hide: () => void };
}
const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('担当のタブ (Web Locks)', () => {
  it('only the first tab is in charge; ready resolves for both', async () => {
    const locks = fakeLocks();
    const a = webLockOwner(locks, ['alarm']);
    await a.ready;
    const b = webLockOwner(locks, ['alarm']);
    await b.ready;
    expect([a.owns('alarm'), b.owns('alarm')]).toEqual([true, false]);
    a.stop(); b.stop();
  });

  it('when the tab in charge goes away, the next one takes over and is told', async () => {
    const locks = fakeLocks();
    const a = webLockOwner(locks, ['alarm', 'agenda']);
    await a.ready;
    const b = webLockOwner(locks, ['alarm', 'agenda']);
    await b.ready;
    let told = 0;
    b.onChange(() => { told++; });
    a.stop();
    await flush();
    expect([b.owns('alarm'), b.owns('agenda'), a.owns('alarm')]).toEqual([true, true, false]);
    expect(told).toBe(2);
    b.stop();
  });

  it('a task not asked at start is asked on first use (false until granted)', async () => {
    const locks = fakeLocks();
    const a = webLockOwner(locks, []);
    expect(a.owns('share')).toBe(false);
    await flush();
    expect(a.owns('share')).toBe(true);
    a.stop();
  });

  it('a stopped tab leaves the queue (never granted later)', async () => {
    const locks = fakeLocks();
    const a = webLockOwner(locks, ['alarm']);
    await a.ready;
    const b = webLockOwner(locks, ['alarm']);
    await b.ready;
    b.stop();
    const c = webLockOwner(locks, ['alarm']);
    await c.ready;
    a.stop();
    await flush();
    expect([b.owns('alarm'), c.owns('alarm')]).toEqual([false, true]);
    c.stop();
  });

  it('the tab that comes to the front takes over (background timers are throttled); the other is told and gets it back when that tab closes (review 2026-12-04 #33)', async () => {
    const locks = fakeLocks();
    const pa = fakePage(false), pb = fakePage(true);
    const a = webLockOwner(locks, ['alarm'], pa);
    await a.ready;
    const b = webLockOwner(locks, ['alarm'], pb);
    await b.ready;
    expect([a.owns('alarm'), b.owns('alarm')]).toEqual([true, false]);
    let toldA = 0;
    a.onChange(() => { toldA++; });
    pa.hide(); pb.show();
    await flush();
    expect([a.owns('alarm'), b.owns('alarm')]).toEqual([false, true]);
    expect(toldA).toBe(1);
    // Coming back to the front takes it back; hiding alone never gives it away.
    pb.hide();
    await flush();
    expect(b.owns('alarm')).toBe(true);
    pa.show();
    await flush();
    expect([a.owns('alarm'), b.owns('alarm')]).toEqual([true, false]);
    // A closes: B (waiting in line again) takes over.
    a.stop();
    await flush();
    expect(b.owns('alarm')).toBe(true);
    b.stop();
  });

  it('handed over again and again (closed, taken to the front, closed): some open tab is always in charge (review 2026-12-05 #33)', async () => {
    const locks = fakeLocks();
    const pa = fakePage(false), pb = fakePage(true), pc = fakePage(true);
    const a = webLockOwner(locks, ['alarm'], pa);
    await a.ready;
    const b = webLockOwner(locks, ['alarm'], pb);
    await b.ready;
    const c = webLockOwner(locks, ['alarm'], pc);
    await c.ready;
    a.stop();
    await flush();
    expect([b.owns('alarm'), c.owns('alarm')]).toEqual([true, false]);
    pc.show();
    await flush();
    expect([b.owns('alarm'), c.owns('alarm')]).toEqual([false, true]);
    c.stop();
    await flush();
    expect(b.owns('alarm')).toBe(true);
    // Once more with a new tab: B (granted from the queue twice now) still waits in line after losing it.
    const pd = fakePage(true);
    const dd = webLockOwner(locks, ['alarm'], pd);
    await dd.ready;
    pd.show();
    await flush();
    expect([b.owns('alarm'), dd.owns('alarm')]).toEqual([false, true]);
    dd.stop();
    await flush();
    expect(b.owns('alarm')).toBe(true);
    b.stop();
  });

  it('a tab opened in front takes the charge at once (review 2026-12-06 #33: only visibilitychange did, which a new tab never gets)', async () => {
    const locks = fakeLocks();
    const a = webLockOwner(locks, ['alarm', 'agenda'], fakePage(true));
    await a.ready;
    const b = webLockOwner(locks, ['alarm', 'agenda'], fakePage(false));
    let told = 0;
    b.onChange(() => { told++; });
    await b.ready;
    await flush();
    expect([a.owns('alarm'), a.owns('agenda'), b.owns('alarm'), b.owns('agenda')]).toEqual([false, false, true, true]);
    expect(told).toBeGreaterThan(0);
    // A opened in the background waits in line (as before).
    const c = webLockOwner(locks, ['alarm', 'agenda'], fakePage(true));
    await c.ready;
    await flush();
    expect([b.owns('alarm'), c.owns('alarm')]).toEqual([true, false]);
    b.stop();
    await flush();
    expect(a.owns('alarm') || c.owns('alarm')).toBe(true);
    a.stop(); c.stop();
  });

  it('a stopped tab does not steal when shown', async () => {
    const locks = fakeLocks();
    const a = webLockOwner(locks, ['alarm'], fakePage(false));
    await a.ready;
    const pb = fakePage(true);
    const b = webLockOwner(locks, ['alarm'], pb);
    await b.ready;
    b.stop();
    pb.show();
    await flush();
    expect([a.owns('alarm'), b.owns('alarm')]).toEqual([true, false]);
    a.stop();
  });

  it('without Web Locks every tab is in charge (as before)', async () => {
    const a = webLockOwner(undefined);
    await a.ready;
    expect(a.owns('alarm')).toBe(true);
    expect(THIS_TAB.owns('x')).toBe(true);
  });
});
