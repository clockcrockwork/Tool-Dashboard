/**
 * ブラウザとスマホの「戻る」との連動（仕様書 7章、実装ガイド 9章「画面の行き来」）.
 *
 * Every open layer (シート・前面表示・メニュー・ダイアログ・案内・編集モード, `store/back.ts`) has one history entry above the
 * page's own entry, so the browser / phone back closes the top layer only and never leaves the page while something is
 * open. When a layer closes another way (「‹」, ×, Esc, a tap outside) the entries go back too, so the count stays the
 * same as the open layers (× closes several at once and goes back that many).
 *
 * The entries keep the URL as it is (`#p=3`) and carry their level in `history.state` (`lgdBack`). A forward move to an
 * entry whose layer is gone (it cannot be reopened) goes back again. Only the app (`App.vue`) turns this on: stories and
 * the gallery draw several dashboards on one page and must not touch the history.
 *
 * Nothing is pushed before the user has done something on the page (`navigator.userActivation`): Chrome skips entries a
 * page added without a user action when going back (history manipulation intervention), so the first-visit tour pushed
 * at load could make the back leave the page. The first click / tap / key press pushes what is open then.
 */
import { watch } from 'vue';
import type { Dashboard } from '../store/store';
import { backDepth } from '../store/back';
import { closeMenu } from '../store/overlays';

export type HistoryLike = Pick<History, 'state' | 'pushState' | 'replaceState' | 'go'>;
type ActivationType = 'pointerup' | 'click' | 'keydown' | 'contextmenu';
export type BackWindow = {
  history: HistoryLike;
  /** `hasBeenActive`: the user has already done something on the page (missing: wait for a click / key press). */
  navigator?: { userActivation?: { hasBeenActive: boolean } };
  addEventListener: (type: 'popstate' | ActivationType, fn: (e: Event) => void, capture?: boolean) => void;
  removeEventListener: (type: 'popstate' | ActivationType, fn: (e: Event) => void, capture?: boolean) => void;
};
/** Events that may come with the first user action (a right click opens the widget menu without a click event). */
const ACTIVATION: ActivationType[] = ['pointerup', 'click', 'keydown', 'contextmenu'];

const KEY = 'lgdBack';
/** If the browser never answers a `history.go()` (it may refuse in a sandbox), stop waiting after this long. */
const POP_WAIT_MS = 1000;

/** The layer level a history entry stands for (0: the page itself). */
export function levelOf(state: unknown): number {
  const v = state && typeof state === 'object' ? (state as Record<string, unknown>)[KEY] : undefined;
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0;
}
function withLevel(state: unknown, n: number): Record<string, unknown> {
  const base = state && typeof state === 'object' ? { ...(state as Record<string, unknown>) } : {};
  base[KEY] = n;
  return base;
}

/** Closes the top layer as the browser back does: like Esc, and a menu gives focus back to the button that opened it. */
export function closeTop(d: Dashboard): void {
  if (d.ui.mn) closeMenu(d, true);
  else d.back();
}

/**
 * Keeps the history in step with the open layers until the returned function is called. `onPop` runs after each
 * back / forward the browser made (the URL may then show an older `#p=`).
 */
export function syncBackHistory(d: Dashboard, win: BackWindow, opts: { onPop?: () => void } = {}): () => void {
  const h = win.history;
  // After a reload nothing is open, but the tab may stand on an entry of an earlier load: count it as the page.
  let pushed = 0;
  if (levelOf(h.state) > 0) h.replaceState(withLevel(h.state, 0), '');
  let waiting = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = win.navigator?.userActivation?.hasBeenActive === true;
  let actTimer: ReturnType<typeof setTimeout> | undefined;

  function sync(): void {
    if (waiting) return;
    const want = backDepth(d.ui);
    if (want > pushed && active) {
      for (let k = pushed + 1; k <= want; k++) h.pushState(withLevel(h.state, k), '');
      pushed = want;
    } else if (want < pushed) {
      waiting = true;
      // Never answered: take the entry the tab stands on as it is and do not try again (no retry loop; a later layer
      // reuses that entry).
      timer = setTimeout(() => {
        waiting = false;
        pushed = levelOf(h.state);
        if (backDepth(d.ui) > pushed) sync();
      }, POP_WAIT_MS);
      h.go(want - pushed);
    }
  }

  function onPop(e: Event): void {
    const n = levelOf((e as PopStateEvent).state);
    if (waiting) {
      // Our own go(): the layers are already closed.
      waiting = false;
      clearTimeout(timer);
      pushed = n;
    } else {
      // The browser / phone back: close the layers above this entry, top first.
      pushed = n;
      for (let i = 0; i < 16 && backDepth(d.ui) > n; i++) closeTop(d);
    }
    // A forward move to a layer that is gone goes back again.
    sync();
    opts.onPop?.();
  }

  // The first user action: push what is open once its handlers have run (a click that closes the tour pushes nothing).
  // Esc is not a user action for the browser: keep waiting.
  function onActivate(): void {
    clearTimeout(actTimer);
    actTimer = setTimeout(() => {
      if (win.navigator?.userActivation?.hasBeenActive === false) return;
      unlisten();
      active = true;
      sync();
    }, 0);
  }
  function unlisten(): void {
    for (const t of ACTIVATION) win.removeEventListener(t, onActivate, true);
  }

  win.addEventListener('popstate', onPop);
  if (!active) for (const t of ACTIVATION) win.addEventListener(t, onActivate, true);
  const stop = watch(() => backDepth(d.ui), sync, { immediate: true });
  return () => {
    stop();
    clearTimeout(timer);
    clearTimeout(actTimer);
    unlisten();
    win.removeEventListener('popstate', onPop);
  };
}
