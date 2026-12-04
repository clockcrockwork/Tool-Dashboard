import { describe, expect, it } from 'vitest';
import { THIS_TAB, webLockOwner, type LockManagerLike } from './owner';

/** A lock manager shared by "tabs" (exclusive locks, a queue per name, ifAvailable and abort), like navigator.locks. */
function fakeLocks(): LockManagerLike {
  const held = new Map<string, boolean>();
  const queue = new Map<string, (() => void)[]>();
  const grant = (name: string, cb: (lock: unknown) => Promise<void> | void, done: (v: unknown) => void): void => {
    held.set(name, true);
    // Granted asynchronously, like the browser.
    void Promise.resolve().then(() => cb({ name })).then((v) => {
      held.set(name, false);
      done(v);
      const next = queue.get(name)?.shift();
      next?.();
    });
  };
  return {
    request: (name, opts, cb) => new Promise((done, fail) => {
      if (!held.get(name)) { grant(name, cb, done); return; }
      if (opts.ifAvailable) { void Promise.resolve(cb(null)).then(done); return; }
      const go = (): void => { grant(name, cb, done); };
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

  it('without Web Locks every tab is in charge (as before)', async () => {
    const a = webLockOwner(undefined);
    await a.ready;
    expect(a.owns('alarm')).toBe(true);
    expect(THIS_TAB.owns('x')).toBe(true);
  });
});
