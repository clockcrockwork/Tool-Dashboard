/**
 * 外部の情報の取得と5つの状態（RSS・GitHub PR・今日は何の日で共通）. 天気（`weather/status.ts`）の仕組みを、段の無い1つの取得に
 * 縮めたもの（仕様書 3章「状態」「段階表示」、実装ガイド 8章、review #7）。保存しない（Dashboard ごとの runtime）。
 *
 *  - 状態（通常・読み込み中・更新中・空・失敗）は置いた1個ごと（RSS を2つ置いたとき、片方の「もう一度」がもう片方に出ない。P3e）。
 *    開発用の表示テストは `setState(d, 'err')` で全部の配置をその状態にする（プロトタイプの `demo`）。共通の枠が登録の `states`
 *    に合わせて覆いを出す。
 *  - 取得・更新は**表示中のとき**（`isShown`）だけ。見本は起動したときから届いている（プロトタイプと同じく、始めに読み込み中を
 *    出さない）。表示されたときに古ければ（登録の `refresh.every`。P4 まで null＝見本を取り直さない）取り直し、「更新中」を経て
 *    差し替える。取るものが変わった（`key`。今日は何の日の日付）ときも、表示中なら取り直す。それまでは前の内容を出しておく。
 *  - 表示されなくなった・部品が外れた（unmount）時点で取得と timer を止め、そのあとに届いた古い応答は捨てる。
 *  - 「もう一度」「接続する」は読み込み中を経て取り直す（プロトタイプ `stRetry`）。
 *
 * P2c の外部の情報の種類（RSS・GitHub PR・今日は何の日）で共通の部品なので `src/widgets/shared/` に置く。
 */
import { onScopeDispose, reactive, watch } from 'vue';
import type { Dashboard } from '../../app/store/store';
import { isShown } from '../../app/store/visibility';
import type { WxState } from '../weather/weather';

export type SourceState = WxState;

/** 取得の境界（P4 で実際の取得先に差し替える）. Rejects when aborted or failed. */
export type SourceAdapter<T> = Readonly<{ fetch: (key: string, signal: AbortSignal) => Promise<T> }>;

/** 見本の取得: `ms` 後に見本が届く（接続の点で見本と示す。実際に取得できたとは扱わない）. */
export function sampleAdapter<T>(get: (key: string) => T, ms = 1100): SourceAdapter<T> {
  return {
    fetch: (key, signal) => new Promise<T>((resolve, reject) => {
      const abort = (): void => { reject(new DOMException('Aborted', 'AbortError')); };
      if (signal.aborted) { abort(); return; }
      const t = setTimeout(() => { resolve(get(key)); }, ms);
      signal.addEventListener('abort', () => { clearTimeout(t); abort(); }, { once: true });
    }),
  };
}

/** One placement's content: what it is for (`key`), the value, when it arrived, and whether a fetch is running. */
/**
 * `again`: the answer of 「もう一度」 came while the placement was not shown, so it was not used; it is fetched again when the
 * placement is shown (review 2026-12-05 #26: it stayed 「読み込み中」 for good before).
 */
/**
 * `st`: the placement's state (P3e: one per placement). `retrying`: 「読み込み中」 was set by 「もう一度」 (not forced by the
 * display test), so the failure of the newest fetch ends it as 失敗 — also a fetch for another key started meanwhile
 * (review 2026-12-08 #26: it stayed 「読み込み中」).
 */
/**
 * `forced`: `st` was chosen by the display test (`setState`) and is kept by the fetches; a 失敗 that a fetch ended in is not
 * forced, so the next fetch shows 更新中 and its success ends it (review 2026-12-16 #45: it stayed 「取得できませんでした」
 * over the new forecast).
 */
export type SourcePlace<T> = {
  key: string; val: T; at: number; busy: boolean; again?: boolean; st: SourceState; retrying?: boolean; forced?: boolean;
};
/** `st`: the state the display test chose (`setState`); a placement made later starts in it. */
export type SourceRuntime<T> = { st: SourceState; places: Record<string, SourcePlace<T>> };

export type SourceOpts<T> = Readonly<{ adapter?: SourceAdapter<T>; refreshMs?: number | null }>;

export type Source<T> = Readonly<{
  runtime: (d: Dashboard) => SourceRuntime<T>;
  /** The content of a placement (the sample for `key` from the start). */
  place: (d: Dashboard, id: string, key: string) => SourcePlace<T>;
  /** The state of placement `id` (without `id`: the one the display test chose). */
  state: (d: Dashboard, id?: string) => SourceState;
  /** Display test hook: force one of the 5 states on every placement. */
  setState: (d: Dashboard, st: SourceState) => void;
  /** 「もう一度」「接続する」: 読み込み中 → 届いたら通常（失敗なら失敗）. */
  retry: (d: Dashboard, id: string, key: string, opts?: SourceOpts<T>) => void;
  /**
   * Fetches and refreshes one placement while it is shown; stops when the current effect scope ends (the widget's unmount).
   * `key` says what to fetch (it may change). Returns the placement's content.
   */
  use: (d: Dashboard, id: string, key: () => string, opts?: SourceOpts<T>) => SourcePlace<T>;
}>;

export type SourceDef<T> = Readonly<{
  /** The sample for `key` (there from the start; P4: the last saved content or nothing). */
  initial: (key: string) => T;
  /** Default adapter (the sample). */
  adapter: () => SourceAdapter<T>;
  /** Freshness (ms); null: not refreshed until P4 sets the interval (registry `refresh.every`). */
  refreshMs: number | null;
  /** The value is empty (→ 空). */
  empty?: (v: T) => boolean;
  /**
   * When the initial value arrived (ms; 0: never — fetched as soon as it is shown). Without it, the initial value counts as
   * arrived when the placement is made (the sample is there from the start). P4b: a saved forecast's own time.
   */
  initialAt?: (v: T) => number;
  /** Keys for which nothing is fetched (P4b: offline, or 「現在地」 before the position is known). A running fetch stops. */
  skip?: (key: string) => boolean;
}>;

export function externalSource<T>(def: SourceDef<T>): Source<T> {
  const runtimes = new WeakMap<Dashboard, SourceRuntime<T>>();
  /**
   * The newest request of each placement (a shown fetch or 「もう一度」). Only its answer is used: an older one — a retry for
   * the feed chosen before, a retry overtaken by a fetch for a new key — is dropped (review 2026-12-04 #26).
   */
  const gens = new WeakMap<SourcePlace<T>, number>();
  const nextGen = (p: SourcePlace<T>): number => {
    const g = (gens.get(p) ?? 0) + 1;
    gens.set(p, g);
    return g;
  };
  const latest = (p: SourcePlace<T>, g: number): boolean => gens.get(p) === g;
  const runtime = (d: Dashboard): SourceRuntime<T> => {
    let r = runtimes.get(d);
    if (!r) {
      const init: SourceRuntime<T> = { st: 'ok', places: {} };
      r = reactive(init);
      runtimes.set(d, r);
    }
    return r;
  };
  const place = (d: Dashboard, id: string, key: string): SourcePlace<T> => {
    const r = runtime(d);
    let p = r.places[id];
    if (!p) {
      const val = def.initial(key);
      r.places[id] = { key, val, at: def.initialAt ? def.initialAt(val) : d.now(), busy: false, st: r.st, forced: r.st !== 'ok' };
      p = r.places[id];
    }
    return p;
  };
  /** After a fetch: the state it settles in (a state forced by the display test is kept). */
  const settle = (r: SourcePlace<T>, val: T): void => {
    if (r.st === 'load' || r.st === 'stale') { r.st = def.empty?.(val) ? 'empty' : 'ok'; r.forced = false; }
    r.retrying = false;
  };
  /** After the newest fetch failed: 更新中, or 読み込み中 that 「もう一度」 set, becomes 失敗. */
  const failed = (r: SourcePlace<T>, again = false): void => {
    if (r.st === 'stale' || (r.st === 'load' && (again || r.retrying))) { r.st = 'err'; r.forced = false; }
    r.retrying = false;
  };

  const retry = (d: Dashboard, id: string, key: string, opts: SourceOpts<T> = {}): void => {
    if (def.skip?.(key)) return;
    const p = place(d, id, key);
    const r = p;
    r.st = 'load';
    r.retrying = true;
    r.forced = false;
    const g = nextGen(p);
    const adapter = opts.adapter ?? def.adapter();
    p.again = false;
    adapter.fetch(key, new AbortController().signal).then((val) => {
      // Only the newest request of this placement, while it is shown (the same rule as the shown fetch). Not shown any
      // more: fetched again when it is shown (`use`), so it does not stay 「読み込み中」.
      if (!latest(p, g) || r.st !== 'load') return;
      if (!isShown(d, id)) { p.again = true; return; }
      Object.assign(p, { key, val, at: d.now() });
      settle(r, val);
    }, () => {
      if (!latest(p, g) || r.st !== 'load') return;
      if (!isShown(d, id)) { p.again = true; return; }
      failed(r, true);
    });
  };

  const use = (d: Dashboard, id: string, key: () => string, opts: SourceOpts<T> = {}): SourcePlace<T> => {
    const adapter = opts.adapter ?? def.adapter();
    const refreshMs = opts.refreshMs === undefined ? def.refreshMs : opts.refreshMs;
    const p = place(d, id, key());
    const r = p;
    let running: { ac: AbortController; key: string; g: number; again: boolean } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    const endStale = (): void => { if (r.st === 'stale') r.st = 'ok'; };
    /**
     * `away`: stopped because the placement is not shown (or the part closed). A fetch of 「もう一度」 stopped so is fetched
     * again on the next showing (review 2026-12-06 #26: it stayed 「読み込み中」 with the old content).
     */
    const cancel = (away = false): void => {
      if (!running) return;
      const ac = running.ac;
      if (away && running.again) p.again = true;
      running = null;
      ac.abort();
      p.busy = false;
      endStale();
    };
    const start = (k: string, again = false): void => {
      if (running?.key === k) return;
      cancel();
      const run = { ac: new AbortController(), key: k, g: nextGen(p), again };
      running = run;
      p.busy = true;
      // 取り直す間は「更新中」（前の内容を薄く残す）. 取得の失敗からも（成功すれば失敗の覆いが消える）。
      // 表示テストで決めた状態（失敗など）は上書きしない.
      if (r.st === 'ok' || (r.st === 'err' && !r.forced)) r.st = 'stale';
      adapter.fetch(k, run.ac.signal).then((val) => {
        // 古い応答（止めた後・表示されなくなった後・取るものが変わった後に届いたもの）は捨てる.
        if (stopped || running !== run || !latest(p, run.g) || !isShown(d, id) || key() !== k) return;
        running = null;
        Object.assign(p, { key: k, val, at: d.now(), busy: false });
        settle(r, val);
        sync();
      }, () => {
        if (running !== run) return;
        running = null;
        p.busy = false;
        failed(r, run.again);
        // 自分から取り直す取り先（P4b 天気）は、失敗しても次の間隔でもう一度取る（表示し直すまで止まったままにしない）.
        if (!stopped && refreshMs !== null) {
          if (timer !== null) clearTimeout(timer);
          timer = setTimeout(() => { timer = null; sync(); }, refreshMs);
        }
      });
    };
    function sync(): void {
      if (stopped) return;
      if (timer !== null) { clearTimeout(timer); timer = null; }
      if (!isShown(d, id)) { cancel(true); return; }
      const k = key();
      if (def.skip?.(k)) { cancel(true); return; }
      if (p.again) { p.again = false; start(k, true); return; }
      if (p.key !== k) { start(k); return; }
      if (running) return;
      if (refreshMs === null) return;
      const left = p.at + refreshMs - d.now();
      if (left <= 0) start(k);
      else timer = setTimeout(() => { timer = null; sync(); }, left);
    }

    watch(() => [isShown(d, id), key()] as const, sync, { immediate: true, flush: 'sync' });
    onScopeDispose(() => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      cancel(true);
    });
    return p;
  };

  return {
    runtime, place, retry, use,
    state: (d, id) => (id !== undefined ? runtime(d).places[id]?.st : undefined) ?? runtime(d).st,
    setState: (d, st) => {
      const r = runtime(d);
      r.st = st;
      for (const p of Object.values(r.places)) { p.st = st; p.retrying = false; p.forced = st !== 'ok'; }
    },
  };
}
