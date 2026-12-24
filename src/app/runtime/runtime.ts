/**
 * Dashboard の実行管理（p2a-followup.md 1章「実行状態と予定の管理は Dashboard が持つ」）.
 *
 * - **実行状態**: 置いた1個（配置 ID）ごとに1つ。値と実行 ID（`rid`、変えるたびに新しい番号）を持つ。Dashboard ごとに
 *   メモリにだけ持ち、cfg / data に入れない（実装ガイド 6章。再読み込みで消える）。部品が作り直されても（置き場所・大きさの
 *   変更、前面表示、一時利用を閉じる・開き直す、画面の移動）同じ配置 ID の状態を読むので、続きから見える。
 * - **種類ごとの処理（`Runner`）**: 期限を待つ種類（アラームの見張り、ポモドーロの完了）が登録する。Dashboard が動いている間、
 *   その種類の配置ごとに1回 `start` を呼ぶ（View の mount と関係なく、未配置でも）。処理の無い種類は何も動かさない。
 *   配置が並びから消えたら（読み込み・元に戻す）その処理を止め、期限を取り消す。
 * - **後始末（`onDispose`）**: `Runner` を持たない継続実行（録音のマイクと MediaRecorder、再生中の音）は、始めたときに
 *   その配置の後始末を登録する。配置が並びから消えたとき（読み込み・元に戻す）と、実行管理を止めたとき（Dashboard の終わり）に
 *   1度だけ呼ぶ。外す・置き場所・画面・前面表示・一時利用・unmount では呼ばない（それは止める理由にならない）。
 * - **実行中の一覧（`active`）**: 継続実行の種類（登録の `run: 'continuous'`）で、実行状態が動いている（`on: true`、
 *   ストップウォッチは `run: true`）配置。新しい版の「再読み込み」の確認で「何が止まるか」に使う。
 * - **期限**: `Scheduler`（次の期限に合わせた timer 1本）。タブが裏から戻ったら（`visibilitychange`）期限の来たものを
 *   すぐ判定し直す。古い期限・古い callback を捨てるのは、期限を入れ直す（同じ key）か実行 ID を見比べて行う。
 * - **担当のタブ**: `OwnerLock`（P3a から Web Locks、`owner.ts`）。知らせ（音・通知）の前に `owns()` を見る。担当が変わったら期限を判定し直す。
 */
import { effectScope, getCurrentScope, onScopeDispose, reactive, shallowReactive, watch, type EffectScope } from 'vue';
import type { Dashboard } from '../store/store';
import { defOf, kindOf } from '../registry/instances';
import { Scheduler } from './scheduler';
import { THIS_TAB, type OwnerLock } from './owner';
import { memoryFiredLog, type FiredLog } from './fired';
import { closeOldWhenVeiled, notify, type NotifyMsg, type NotifySent } from './notify';

/** Whether the page (tab) is being looked at; replaceable in tests. */
export type PageVisibility = Readonly<{ hidden: () => boolean; onChange: (fn: () => void) => () => void }>;

export const DOCUMENT_PAGE: PageVisibility = {
  hidden: () => typeof document !== 'undefined' && document.hidden,
  onChange: (fn) => {
    if (typeof document === 'undefined') return () => {};
    document.addEventListener('visibilitychange', fn);
    return () => { document.removeEventListener('visibilitychange', fn); };
  },
};

/** What a kind's handler gets for one placement. */
export type RunCtx = Readonly<{
  d: Dashboard;
  /** Placement ID. */
  id: string;
  kind: string;
  /** Calls `fn(now)` once at or after `at` (replaces this placement's deadline named `sub`). */
  at: (at: number, fn: (now: number) => void, sub?: string) => void;
  cancel: (sub?: string) => void;
  /** This tab is in charge of `task` (P3a Web Locks). Prefer `fire`, which also waits for the charge. */
  owns: (task: string) => boolean;
  /** Calls `fn` when the tab in charge of some task changes (read `owns` again). Returns the stop; also stopped with the scope. */
  onOwner: (fn: () => void) => () => void;
  /**
   * A firing of a shared notice (アラーム・予定・カウントダウン, task `task`): notified once across the tabs, by the tab in
   * charge. In a tab not in charge it is kept waiting until `until` and notified if this tab takes the charge before then
   * and no tab has notified it yet (`fired.ts`). The runner counts the firing as judged either way.
   * `opts` (`FireOpts`): checked and built again when the firing is told, and told back to the runner.
   */
  fire: (task: string, msg: NotifyMsg, until: number, opts?: FireOpts) => void;
  /** The shared notification (`notify.ts`) for this placement. */
  notify: (msg: NotifyMsg) => NotifySent;
  /** Shows (or with null, clears) this placement in the 実行中 bar (see `Activity`). Cleared when the handler stops. */
  active: (a: ActivityText | null) => void;
}>;

/**
 * 実行中の表示（利用者の決定 2026-12-04 U5）: something that keeps going after its widget is closed or unplaced and makes
 * itself noticed (sound, microphone, a timer that will notify) is listed in the bar above the bottom bar with 「止める」, so
 * the user can find and stop it without hunting for the widget. Kinds set it while running: ポモドーロ, 録音, ミュージック, 環境音.
 */
export type ActivityText = Readonly<{ label: string; stop: () => void }>;
export type Activity = ActivityText & Readonly<{ id: string }>;

/**
 * A kind's handler. `start` runs once per placement inside its own effect scope while the Dashboard runs: it may use
 * `watch` (use `flush: 'sync'` so a change of settings re-plans at once) and `onScopeDispose`. Deadlines set through the
 * context are cancelled when the scope stops.
 */
export type Runner = Readonly<{ start: (ctx: RunCtx) => void }>;

/**
 * 要求実行（登録の `run: 'request'`: スクリプト・画像変換・翻訳・AI の生成）の取り決めだけ（P2 の各分類・P4 で作る）.
 * 明示した Run で `set(id, { phase: 'run', … })` して実行 ID を得る。終了・失敗・取消・上限で `phase` を変えて止める。
 * 上限は `at(開始の時刻 + 上限, …)` の期限で、取消・やり直しは実行 ID が変わるので、古い実行の結果（遅れて届いた応答）は
 * 実行 ID を見比べて捨てる。表示・配置の変化（mount・置き場所・画面）で Run しない。時刻・イベントの監視のうち接続で始まるもの
 * （受け渡しの受信）は、接続の設定を `watch` する `Runner` で表す。
 */
export type RequestPhase = 'run' | 'done' | 'fail' | 'cancel' | 'limit';

export type RuntimeOptions = Readonly<{ owner?: OwnerLock; page?: PageVisibility; fired?: FiredLog }>;
/** What `RunCtx.fire` asks the runner when the firing is told (at once, or later when the charge comes to this tab). */
export type FireOpts = Readonly<{
  /**
   * Whether the firing is still meant under the settings now (review 2026-12-06 #33: an alarm turned off while its firing
   * waited rang when the charge came).
   */
  still?: () => boolean;
  /** The notice under the settings now (its key is kept): a name changed while waiting is told (review 2026-12-08 #33). */
  msg?: () => NotifyMsg;
  /**
   * Called when this tab tells it: what is saved as told is saved then, not when a tab not in charge judged it (review
   * 2026-12-08 #33: the countdown saved its day as told, so after closing the tabs untold it never told that day).
   */
  told?: () => void;
}>;
type Waiting = Readonly<{ id: string; task: string; msg: NotifyMsg; until: number; opts?: FireOpts }>;

type Slot = Readonly<{ rid: number; v: unknown }>;

/** A 要求実行 run state with a run in progress (`phase: 'run'`, `RequestPhase`). */
function isRequesting(v: unknown): boolean {
  return !!v && typeof v === 'object' && (v as { phase?: unknown }).phase === 'run';
}

/** A run state that says it is running: `on: true` (ポモドーロ・録音) or `run: true` (ストップウォッチ). */
function isRunning(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false;
  const o = v as { on?: unknown; run?: unknown };
  return o.on === true || o.run === true;
}

export class Runtime {
  readonly sched: Scheduler;
  /** The tab is in front (follows `visibilitychange` while started). Views stop fine redrawing while false. */
  readonly page = reactive({ shown: true });
  private readonly d: Dashboard;
  private readonly slots = shallowReactive<Record<string, Slot>>({});
  private seq = 0;
  private owner: OwnerLock = THIS_TAB;
  private fired: FiredLog = memoryFiredLog();
  /** Firings judged while this tab was not in charge (by notify key). */
  private readonly waiting = new Map<string, Waiting>();
  private stopFn: (() => void) | null = null;
  private readonly scopes = new Map<string, EffectScope>();
  private readonly disposers = new Map<string, Set<() => void>>();
  private readonly acts = shallowReactive<Record<string, Activity>>({});
  private readonly held = shallowReactive<Record<string, string>>({});

  constructor(d: Dashboard) {
    this.d = d;
    this.sched = new Scheduler(() => d.now());
  }

  // ---------- 実行状態 ----------
  /** The run state of a placement, or `fallback` when none was set. */
  state<T>(id: string, fallback: T): T {
    const s = this.slots[id];
    return s ? (s.v as T) : fallback;
  }
  /** The run ID of the placement's current state (0: none). A new ID with every `set`. */
  rid(id: string): number {
    return this.slots[id]?.rid ?? 0;
  }
  /** Replaces the run state; returns its new run ID (callbacks holding an older ID are stale). */
  set(id: string, v: unknown): number {
    const rid = ++this.seq;
    this.slots[id] = { rid, v };
    return rid;
  }
  /**
   * Placements of 継続実行 kinds (`run: 'continuous'`) running now, in board order (`on: true`, or `run: true` for the
   * stopwatch). What a reload would stop.
   */
  active(): string[] {
    return this.d.g.order.filter(id => defOf(id)?.run === 'continuous' && isRunning(this.slots[id]?.v));
  }
  /**
   * Placements of 要求実行 kinds (`run: 'request'`) with a run in progress now — their run state says `phase: 'run'`
   * (スクリプトの実行、画像の変換) — in board order. A reload stops them too (利用者の決定 2026-11-30).
   */
  requesting(): string[] {
    return this.d.g.order.filter(id => defOf(id)?.run === 'request' && isRequesting(this.slots[id]?.v));
  }
  /** What a reload would stop, in board order: running 継続実行 and 要求実行 placements. */
  busy(): string[] {
    return this.d.g.order.filter(id => {
      const run = defOf(id)?.run;
      const v = this.slots[id]?.v;
      return (run === 'continuous' && isRunning(v)) || (run === 'request' && isRequesting(v));
    });
  }
  /**
   * Work that belongs to no placement but that a reload stops too (preparing the local AI from the global settings):
   * `hold` while it runs, `release` when it ends. `heldLabels` are the words for the reload confirmation.
   */
  hold(key: string, label: string): void {
    this.held[key] = label;
  }
  release(key: string): void {
    if (key in this.held) delete this.held[key];
  }
  heldLabels(): string[] {
    return Object.values(this.held);
  }
  /** The words for a busy placement in the reload confirmation: its run state's `label` (「スクリプトの実行」), else the kind name. */
  busyLabel(id: string): string | null {
    const v = this.slots[id]?.v as { label?: unknown } | undefined;
    return v && typeof v === 'object' && typeof v.label === 'string' && v.label ? v.label : null;
  }

  // ---------- 後始末 ----------
  /**
   * Registers a cleanup of a placement's continuing run that has no `Runner` (the microphone of a recording). It is called
   * once, when the placement leaves the order (reading a file, undo) or when the runtime stops; not when the placement is
   * unplaced, moved, shown in front, closed from temporary use or unmounted. Returns the unregistration (call it when the
   * run ends by itself).
   */
  onDispose(id: string, fn: () => void): () => void {
    let set = this.disposers.get(id);
    if (!set) {
      set = new Set();
      this.disposers.set(id, set);
    }
    set.add(fn);
    const own = set;
    return () => {
      own.delete(fn);
      if (!own.size && this.disposers.get(id) === own) this.disposers.delete(id);
    };
  }
  /** Runs and forgets the cleanups of a placement (each at most once). */
  dispose(id: string): void {
    const set = this.disposers.get(id);
    if (!set) return;
    this.disposers.delete(id);
    for (const fn of set) {
      try {
        fn();
      } catch (err) {
        console.error(err);
      }
    }
  }
  /** Placements with a cleanup registered. */
  disposable(): string[] {
    return [...this.disposers.keys()];
  }

  // ---------- 実行中の表示 ----------
  /** What is running now (in the order it started). */
  activities(): Activity[] {
    return Object.values(this.acts);
  }
  /** Sets or clears a placement's entry (kinds without a `Runner`, e.g. 録音, call this directly). */
  setActivity(id: string, a: ActivityText | null): void {
    if (a) this.acts[id] = { id, label: a.label, stop: a.stop };
    else if (id in this.acts) delete this.acts[id];
  }
  // ---------- 動かす ----------
  get running(): boolean {
    return this.stopFn !== null;
  }
  /** Placements whose handler is started. */
  started(): string[] {
    return [...this.scopes.keys()];
  }

  /**
   * Starts the handlers of `runners` (by kind) for every placement in the order, and keeps following the order. Call
   * once when the Dashboard starts (`DashboardRoot`); returns the stop (releases every timer and listener).
   */
  start(runners: Readonly<Record<string, Runner>>, opts: RuntimeOptions = {}): () => void {
    if (this.stopFn) return this.stopFn;
    this.owner = opts.owner ?? THIS_TAB;
    this.fired = opts.fired ?? memoryFiredLog();
    const page = opts.page ?? DOCUMENT_PAGE;
    this.page.shown = !page.hidden();
    const begin = (id: string): void => {
      const r = runners[kindOf(id)];
      if (!r || this.scopes.has(id)) return;
      const sc = effectScope(true);
      this.scopes.set(id, sc);
      sc.run(() => { r.start(this.ctx(id)); });
    };
    const end = (id: string): void => {
      this.setActivity(id, null);
      this.scopes.get(id)?.stop();
      this.scopes.delete(id);
      this.sched.cancelPrefix(id + '|');
    };
    const root = effectScope(true);
    root.run(() => {
      closeOldWhenVeiled(this.d);
      watch(() => this.d.g.order.filter(id => !!runners[kindOf(id)]), (ids) => {
        for (const id of [...this.scopes.keys()]) if (!ids.includes(id)) end(id);
        for (const id of ids) begin(id);
      }, { immediate: true, flush: 'sync' });
      // Cleanups of placements that left the order (reading a file, undo). Unplacing keeps the placement in the order.
      // Such a placement is no longer running either (実行中の表示).
      watch(() => [...this.d.g.order], (ids) => {
        for (const id of [...this.disposers.keys()]) if (!ids.includes(id)) this.dispose(id);
        for (const id of Object.keys(this.acts)) if (!ids.includes(id)) this.setActivity(id, null);
      }, { immediate: true, flush: 'sync' });
    });
    // A tab coming back from the background: deadlines whose timer was held back are judged now, by the clock.
    const offPage = page.onChange(() => {
      this.page.shown = !page.hidden();
      if (this.page.shown) this.sched.run();
    });
    // The charge moved here: firings judged while waiting are told first, then deadlines are judged again.
    const offOwner = this.owner.onChange(() => { this.flushWaiting(); this.sched.run(); });
    this.stopFn = () => {
      root.stop();
      for (const id of [...this.scopes.keys()]) end(id);
      for (const id of [...this.disposers.keys()]) this.dispose(id);
      offPage();
      offOwner();
      this.waiting.clear();
      this.sched.stop();
      this.stopFn = null;
    };
    return this.stopFn;
  }

  /** See `RunCtx.fire`. */
  private fire(w: Waiting): void {
    const key = w.msg.key;
    if (this.d.now() >= w.until || this.fired.has(key) || !this.d.g.order.includes(w.id) || (w.opts?.still && !w.opts.still())) { this.waiting.delete(key); return; }
    if (!this.owner.owns(w.task)) { this.waiting.set(key, w); return; }
    this.waiting.delete(key);
    this.fired.add(key, this.d.now());
    notify(this.d, w.id, w.opts?.msg ? { ...w.opts.msg(), key } : w.msg);
    w.opts?.told?.();
  }
  private flushWaiting(): void {
    for (const w of [...this.waiting.values()]) this.fire(w);
  }
  /** Firings judged in this tab and waiting for the charge (tests). */
  waitingKeys(): string[] {
    return [...this.waiting.keys()];
  }

  private ctx(id: string): RunCtx {
    const key = (sub = ''): string => id + '|' + sub;
    return {
      d: this.d, id, kind: kindOf(id),
      at: (at, fn, sub) => { this.sched.at(key(sub), at, fn); },
      cancel: (sub) => { this.sched.cancel(key(sub)); },
      owns: task => this.owner.owns(task),
      onOwner: (fn) => {
        const off = this.owner.onChange(fn);
        if (getCurrentScope()) onScopeDispose(off);
        return off;
      },
      fire: (task, msg, until, opts) => { this.fire({ id, task, msg, until, ...(opts ? { opts } : {}) }); },
      notify: msg => notify(this.d, id, msg),
      active: (a) => { this.setActivity(id, a); },
    };
  }
}

const runtimes = new WeakMap<Dashboard, Runtime>();

/** The Dashboard's runtime (created on first use; handlers run only after `startRuntime`). */
export function runtimeOf(d: Dashboard): Runtime {
  let r = runtimes.get(d);
  if (!r) {
    r = new Runtime(d);
    runtimes.set(d, r);
  }
  return r;
}

export function startRuntime(d: Dashboard, runners: Readonly<Record<string, Runner>>, opts?: RuntimeOptions): () => void {
  return runtimeOf(d).start(runners, opts);
}
