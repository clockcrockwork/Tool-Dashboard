import type { CDPSession, Page } from '@playwright/test';

/**
 * #30 の計測（何も起きなければ何もしない）. ページの最初に入れて、timer・描画フレーム・listener・observer の数と、
 * ウィジェットごとの DOM の変化を数える。値を決めて合否にするのではなく、**増え続けない・関係ない所が変わらない**を見るための数。
 */
export type ProbeCounts = {
  timeoutsFired: number; intervalsFired: number; rafFired: number;
  liveIntervals: number; liveTimeouts: number; pendingRaf: number;
  liveObservers: number; winDocListeners: number;
  mutated: Record<string, number>;
  /** 開発用のビルドだけ（本番は空）. */
  renders: Record<string, number>;
  /** 計測の間に呼ばれた setTimeout を置いた場所（調べる用）. */
  timeoutFrom: string[];
};

export function probeInit(): void {
  type W = Window & { __idle?: unknown };
  const w = window as W;
  const s = {
    timeoutsFired: 0, intervalsFired: 0, rafFired: 0,
    intervals: new Set<number>(), timeouts: new Set<number>(), rafs: new Set<number>(),
    observers: 0, winDoc: 0, mutated: {} as Record<string, number>, renders: {} as Record<string, number>, timeoutFrom: [] as string[],
  };
  // 開発用のビルドだけ: Vue が devtools の hook に知らせる「部品を描き直した」を数える（見た目が変わらない描き直しも数える）
  type Inst = { type?: { __name?: string; name?: string }; props?: { id?: unknown } };
  (window as unknown as Record<string, unknown>).__VUE_DEVTOOLS_GLOBAL_HOOK__ = {
    enabled: true, appRecords: [],
    emit: (ev: string, ...a: unknown[]) => {
      if (ev !== 'component:updated') return;
      const inst = a[3] as Inst | undefined;
      const name = (inst?.type?.__name ?? inst?.type?.name ?? '?') + (typeof inst?.props?.id === 'string' ? '#' + inst.props.id : '');
      s.renders[name] = (s.renders[name] ?? 0) + 1;
    },
    on: () => {}, once: () => {}, off: () => {},
  };
  const st = window.setTimeout.bind(window); const ct = window.clearTimeout.bind(window);
  const si = window.setInterval.bind(window); const ci = window.clearInterval.bind(window);
  const raf = window.requestAnimationFrame.bind(window); const caf = window.cancelAnimationFrame.bind(window);
  type TF = (...a: unknown[]) => void;
  window.setTimeout = ((fn: TF | string, ms?: number, ...a: unknown[]) => {
    const from = (new Error().stack ?? '').split('\n')[2]?.trim() ?? '';
    const id: number = st((...b: unknown[]) => { s.timeouts.delete(id); s.timeoutsFired++; s.timeoutFrom.push(from); if (typeof fn === 'function') fn(...b); }, ms, ...a);
    s.timeouts.add(id); return id;
  }) as typeof window.setTimeout;
  window.clearTimeout = ((id?: number) => { if (id !== undefined) s.timeouts.delete(id); ct(id); }) as typeof window.clearTimeout;
  window.setInterval = ((fn: TF | string, ms?: number, ...a: unknown[]) => {
    const id = si((...b: unknown[]) => { s.intervalsFired++; if (typeof fn === 'function') fn(...b); }, ms, ...a);
    s.intervals.add(id); return id;
  }) as typeof window.setInterval;
  window.clearInterval = ((id?: number) => { if (id !== undefined) s.intervals.delete(id); ci(id); }) as typeof window.clearInterval;
  window.requestAnimationFrame = (fn: FrameRequestCallback) => {
    const id = raf((t) => { s.rafs.delete(id); s.rafFired++; fn(t); });
    s.rafs.add(id); return id;
  };
  window.cancelAnimationFrame = (id: number) => { s.rafs.delete(id); caf(id); };
  for (const name of ['ResizeObserver', 'IntersectionObserver', 'MutationObserver'] as const) {
    const Orig = window[name] as unknown as { new (...a: unknown[]): { disconnect: () => void } ; prototype: { disconnect: () => void } };
    if (!Orig) continue;
    const disc = Orig.prototype.disconnect;
    Orig.prototype.disconnect = function (this: { __live?: boolean }) { if (this.__live) { this.__live = false; s.observers--; } disc.call(this); };
    const Wrapped = function (this: unknown, ...a: unknown[]) { const o = new Orig(...a) as { __live?: boolean }; o.__live = true; s.observers++; return o; } as unknown as typeof Orig;
    Wrapped.prototype = Orig.prototype;
    (window as unknown as Record<string, unknown>)[name] = Wrapped;
  }
  // The originals are called later with .call(this, …) on each target, so they are kept unbound on purpose.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const add = EventTarget.prototype.addEventListener; const rem = EventTarget.prototype.removeEventListener;
  const keyed = new WeakMap<object, Set<unknown>>();
  const isWD = (t: unknown) => t === window || t === document;
  EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, fn: unknown, opt?: unknown) {
    if (isWD(this) && fn) {
      let set = keyed.get(this); if (!set) { set = new Set(); keyed.set(this, set); }
      const k = type + '|' + String(typeof opt === 'object' && opt ? !!(opt as { capture?: boolean }).capture : !!opt);
      const key = { k, fn };
      for (const x of set) { const y = x as { k: string; fn: unknown }; if (y.k === k && y.fn === fn) return add.call(this, type, fn as EventListener, opt as AddEventListenerOptions); }
      set.add(key); s.winDoc++;
      if (typeof opt === 'object' && opt && (opt as { once?: boolean }).once) { /* once: counted until removed or fired (approximate) */ }
    }
    return add.call(this, type, fn as EventListener, opt as AddEventListenerOptions);
  };
  EventTarget.prototype.removeEventListener = function (this: EventTarget, type: string, fn: unknown, opt?: unknown) {
    if (isWD(this) && fn) {
      const set = keyed.get(this);
      const k = type + '|' + String(typeof opt === 'object' && opt ? !!(opt as { capture?: boolean }).capture : !!opt);
      if (set) for (const x of set) { const y = x as { k: string; fn: unknown }; if (y.k === k && y.fn === fn) { set.delete(x); s.winDoc--; break; } }
    }
    return rem.call(this, type, fn as EventListener, opt as EventListenerOptions);
  };
  const watch = (): void => {
    const root = document.querySelector('.dash');
    if (!root) { st(watch, 50); return; }
    new MutationObserver((list) => {
      for (const m of list) {
        const el = (m.target instanceof Element ? m.target : m.target.parentElement)?.closest('.w[data-wid]');
        const id = el?.getAttribute('data-wid') ?? '(外)';
        s.mutated[id] = (s.mutated[id] ?? 0) + 1;
      }
    }).observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
    s.observers--; // the probe's own observer is not the app's
  };
  document.addEventListener('DOMContentLoaded', watch); s.winDoc--;
  w.__idle = {
    reset: () => { s.timeoutsFired = 0; s.intervalsFired = 0; s.rafFired = 0; s.mutated = {}; s.renders = {}; s.timeoutFrom = []; },
    read: () => ({
      timeoutsFired: s.timeoutsFired, intervalsFired: s.intervalsFired, rafFired: s.rafFired,
      liveIntervals: s.intervals.size, liveTimeouts: s.timeouts.size, pendingRaf: s.rafs.size,
      liveObservers: s.observers, winDocListeners: s.winDoc, mutated: { ...s.mutated }, renders: { ...s.renders }, timeoutFrom: [...s.timeoutFrom],
    }),
  };
}

export async function probeReset(page: Page): Promise<void> {
  await page.evaluate(() => { (window as unknown as { __idle: { reset: () => void } }).__idle.reset(); });
}
export async function probeRead(page: Page): Promise<ProbeCounts> {
  return page.evaluate(() => (window as unknown as { __idle: { read: () => ProbeCounts } }).__idle.read());
}

/** Chromium の CDP: GC してから DOM のノード・listener の数（`Memory.getDOMCounters`）. */
export async function domCounters(cdp: CDPSession): Promise<{ nodes: number; jsEventListeners: number }> {
  await cdp.send('HeapProfiler.collectGarbage');
  const c = await cdp.send('Memory.getDOMCounters');
  return { nodes: c.nodes, jsEventListeners: c.jsEventListeners };
}
/** CDP のメトリクス（ScriptDuration・TaskDuration は秒、LayoutCount・RecalcStyleCount は回数）. */
export async function perfMetrics(cdp: CDPSession): Promise<Record<string, number>> {
  const r = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(r.metrics.filter(m => ['ScriptDuration', 'TaskDuration', 'LayoutCount', 'RecalcStyleCount', 'JSHeapUsedSize'].includes(m.name)).map(m => [m.name, m.value]));
}
