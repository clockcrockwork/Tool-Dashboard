import { describe, expect, it } from 'vitest';
import { THIS_TAB, webLockOwner, type LockManagerLike, type PageLike } from './owner';

/** A lock manager shared by "tabs" (exclusive locks, a queue per name, ifAvailable, abort and steal), like navigator.locks. */
function fakeLocks(): LockManagerLike {
  let seq = 0;
  const holder = new Map<string, { id: number; fail: (e: unknown) => void }>();
  const queue = new Map<string, (() => void)[]>();
  const grant = (name: string, cb: (lock: unknown) => Promise<void> | void, done: (v: unknown) => void, fail: (e: unknown) => void): void => {
    const id = ++seq;
    holder.set(name, { id, fail });
    // Granted asynchronously, like the browser.
    void Promise.resolve().then(() => cb({ name })).then((v) => {
      if (holder.get(name)?.id !== id) return; // stolen: already released and rejected
      holder.delete(name);
      done(v);
      queue.get(name)?.shift()?.();
    });
  };
  return {
    request: (name, opts, cb) => new Promise((done, fail) => {
      const h = holder.get(name);
      if (opts.steal) {
        if (h) { holder.delete(name); h.fail(new DOMException('Lock broken by another request with the "steal" option.', 'AbortError')); }
        grant(name, cb, done, fail);
        return;
      }
      if (!h) { grant(name, cb, done, fail); return; }
      if (opts.ifAvailable) { void Promise.resolve(cb(null)).then(done); return; }
      const go = (): void => { grant(name, cb, done, fail); };
      const q = queue.get(name) ?? [];
      q.push(go);
      queue.set(name, q);
      opts.signal?.addEventListener('abort', () => {
        const i = q.indexOf(go);
        if (i >= 0) { q.splice(i, 1); fail(new DOMException('Aborted', 'AbortError')); }
      });
    }),
  };
}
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
