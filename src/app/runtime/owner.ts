import type { InjectionKey } from 'vue';

/**
 * 担当のタブ（実装ガイド 7.3「タブやウィンドウを何枚も開いたとき」、P3a）. 同時に1つだけ動けばよいもの（アラーム・予定・
 * カウントダウンの知らせ。のちに受け渡しの受信、AIモデルの読み込み、中継サーバーへの接続）は、Web Locks API で担当の
 * タブを1枚に決め、閉じたら別のタブが引き継ぐ。
 *
 *  - 仕事ごとに `lgd:<task>` の lock を持ち続ける（返さない Promise）。担当になったら `onChange` で知らせる。
 *  - 担当でないタブも判定と表示は続け、知らせ（音・通知）だけを出さない（各 runner が `ctx.owns(task)` を見る）。
 *  - 起動したときは、まず空いているかだけを聞く（`ifAvailable`）。`ready` はその答えがそろったら解ける。アプリはそれを
 *    待ってから実行を始めるので、起動の直後に来た期限を「まだ担当が決まっていない」で落とさない。
 *  - 前面に来たタブが担当を引き取る（`visibilitychange` で `steal`）。ブラウザは裏のタブのタイマーを強く絞る（1分単位の
 *    ことも）ので、先に開いて裏に回ったタブが担当のままだと、知らせが遅れたり、1分より前に過ぎた期限として鳴らなかったり
 *    する（レビュー 2026-12-04 #33）。引き取られたタブは担当でなくなったと知らされ、列に並び直す（引き取ったタブが閉じたら戻る）。
 *    同じ期限を2回知らせないのは、知らせたことを記録に残す各 runner の側（`told` など）。
 *  - Web Locks が無いブラウザ（古い Safari など）は、今までどおり常に担当（`THIS_TAB`。2枚開くと両方で鳴る）。
 */
export type OwnerLock = Readonly<{
  /** This tab is in charge of `task` (`'alarm'` …) now. */
  owns: (task: string) => boolean;
  /** Called when the tab in charge changes. Returns the cleanup. */
  onChange: (fn: () => void) => () => void;
}>;

/** No Web Locks (or a single-tab test): this tab is always in charge. */
export const THIS_TAB: OwnerLock = {
  owns: () => true,
  onChange: () => () => {},
};

/** The jobs that must run in one tab only (requested at start; others are requested on first use). */
export const OWNER_TASKS = ['alarm', 'agenda', 'countdown'] as const;
export const LOCK_PREFIX = 'lgd:';

/** The part of `navigator.locks` used here (a fake in unit tests). */
export type LockManagerLike = {
  request: (name: string, opts: { ifAvailable?: boolean; signal?: AbortSignal; steal?: boolean }, cb: (lock: unknown) => Promise<void> | void) => Promise<unknown>;
};

/** The part of `document` used here: whether the tab is in front, and when that changes. */
export type PageLike = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;

export type TabOwner = OwnerLock & Readonly<{
  /** Resolves when every task of the start has an answer (held here, or held by another tab and queued). */
  ready: Promise<void>;
  /** Releases every lock and drops the queued requests (the page is closing, tests). */
  stop: () => void;
}>;

export function webLockOwner(
  locks: LockManagerLike | undefined,
  tasks: readonly string[] = OWNER_TASKS,
  page: PageLike | undefined = typeof document === 'undefined' ? undefined : document,
): TabOwner {
  if (!locks) return { ...THIS_TAB, ready: Promise.resolve(), stop: () => {} };
  const held = new Set<string>();
  const asked = new Set<string>();
  const fns = new Set<() => void>();
  /**
   * The queued (waiting) request of each task, aborted to steal or to stop. Only while it waits: it leaves the map when
   * granted, so that losing the lock later can queue a new one (review 2026-12-05 #33: after a second handover no tab
   * was in charge any more).
   */
  const waits = new Map<string, AbortController>();
  /** Per held task: ends the callback's Promise (releases the lock, or lets a stolen request finish). */
  const releases = new Map<string, () => void>();
  let stopped = false;
  const changed = (): void => { for (const f of [...fns]) f(); };
  /** Holds the lock until `stop` (the callback's Promise never resolves before that) or until another tab steals it. */
  const hold = (task: string): Promise<void> => {
    held.add(task);
    changed();
    return new Promise<void>((r) => { releases.set(task, r); });
  };
  /** The request ended while held: another tab stole it. Not in charge any more; wait in line again. */
  const ended = (task: string): void => {
    if (stopped || !held.delete(task)) return;
    releases.get(task)?.();
    releases.delete(task);
    changed();
    wait(task);
  };
  /** `answer`: told whether the lock was granted (only `ifAvailable` is told false). */
  const take = (task: string, opts: { ifAvailable?: boolean; signal?: AbortSignal; steal?: boolean }, answer?: (granted: boolean) => void): Promise<void> =>
    locks.request(LOCK_PREFIX + task, opts, (lock) => {
      answer?.(!!lock && !stopped);
      return lock && !stopped ? hold(task) : undefined;
    }).then(() => { ended(task); }, () => { ended(task); });
  /** Waits in line: granted when the tab in charge closes (or releases). */
  const wait = (task: string): void => {
    if (stopped || waits.has(task)) return;
    const c = new AbortController();
    waits.set(task, c);
    const done = (): void => { if (waits.get(task) === c) waits.delete(task); };
    void take(task, { signal: c.signal }, done).finally(done);
  };
  const steal = (task: string): void => {
    if (stopped || held.has(task)) return;
    const w = waits.get(task);
    waits.delete(task);
    w?.abort();
    void take(task, { steal: true });
  };
  const ask = (task: string): Promise<void> => {
    asked.add(task);
    // `ready`: answered once held here, or once another tab is known to hold it (then wait in line).
    // Held by another tab: a tab in front takes the charge (as on visibilitychange, which a tab opened in front never
    // gets; review 2026-12-06 #33), one in the background waits in line.
    // The steal comes after the `ifAvailable` request has ended (its end would otherwise be read as the stolen lock's).
    const front = (): boolean => !!page && !page.hidden;
    return new Promise<void>((answered) => {
      let granted = false;
      void take(task, { ifAvailable: true }, (g) => {
        granted = g;
        answered();
        if (!g && !front()) wait(task);
      }).finally(() => {
        answered();
        if (!granted && front()) steal(task);
      });
    });
  };
  const onVis = (): void => { if (page && !page.hidden) for (const t of asked) steal(t); };
  page?.addEventListener('visibilitychange', onVis);
  const ready = Promise.all(tasks.map(ask)).then(() => {});
  return {
    owns: (task) => {
      if (!asked.has(task) && !stopped) void ask(task);
      return held.has(task);
    },
    onChange: (fn) => { fns.add(fn); return () => { fns.delete(fn); }; },
    ready,
    stop: () => {
      if (stopped) return;
      stopped = true;
      page?.removeEventListener('visibilitychange', onVis);
      for (const w of waits.values()) w.abort();
      waits.clear();
      held.clear();
      for (const r of releases.values()) r();
      releases.clear();
      changed();
    },
  };
}

/** The app's owner (provided by `main.ts`; Storybook and tests have none and run as `THIS_TAB`). */
export const OWNER_KEY: InjectionKey<TabOwner> = Symbol('owner');

/** The browser's lock manager, if any. */
export function browserLocks(): LockManagerLike | undefined {
  const n = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { locks?: LockManagerLike }).locks;
  return n && typeof n.request === 'function' ? n : undefined;
}
