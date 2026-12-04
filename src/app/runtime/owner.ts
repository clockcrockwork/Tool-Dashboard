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
  request: (name: string, opts: { ifAvailable?: boolean; signal?: AbortSignal }, cb: (lock: unknown) => Promise<void> | void) => Promise<unknown>;
};

export type TabOwner = OwnerLock & Readonly<{
  /** Resolves when every task of the start has an answer (held here, or held by another tab and queued). */
  ready: Promise<void>;
  /** Releases every lock and drops the queued requests (the page is closing, tests). */
  stop: () => void;
}>;

export function webLockOwner(locks: LockManagerLike | undefined, tasks: readonly string[] = OWNER_TASKS): TabOwner {
  if (!locks) return { ...THIS_TAB, ready: Promise.resolve(), stop: () => {} };
  const held = new Set<string>();
  const asked = new Set<string>();
  const fns = new Set<() => void>();
  const ctl = new AbortController();
  const releases: (() => void)[] = [];
  let stopped = false;
  const changed = (): void => { for (const f of [...fns]) f(); };
  /** Holds the lock until `stop` (the callback's Promise never resolves before that). */
  const hold = (task: string): Promise<void> => {
    held.add(task);
    changed();
    return new Promise<void>((r) => { releases.push(r); });
  };
  const ask = (task: string): Promise<void> => {
    asked.add(task);
    const name = LOCK_PREFIX + task;
    return new Promise<void>((answered) => {
      locks.request(name, { ifAvailable: true }, (lock) => {
        if (lock && !stopped) { answered(); return hold(task); }
        // Another tab has it: wait in line. Granted when that tab closes (or releases).
        answered();
        if (!stopped) locks.request(name, { signal: ctl.signal }, () => (stopped ? undefined : hold(task))).catch(() => {});
        return undefined;
      }).catch(() => { answered(); });
    });
  };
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
      ctl.abort();
      held.clear();
      for (const r of releases.splice(0)) r();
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
