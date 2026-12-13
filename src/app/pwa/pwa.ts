/**
 * PWA のページ側（P3c、実装ガイド 7.2, docs/lgd/p3.md「P3c PWA」）: Service Worker（`src/sw/sw.ts`）の登録と新しい版の帯、
 * 保存の永続化、アプリのバッジ。アプリ（`main.ts`）だけが呼ぶ（Storybook とギャラリーは呼ばない）.
 *
 * 新しい版が届いたとき（実装ガイド 7.2）:
 * - 新しい Service Worker が入って待っている（`waiting`）とき、帯「新しい版があります」を出す（`d.ui.upd`）。勝手に再読み込みしない。
 * - 「再読み込み」（`applyUpdate`）で待っている版に `skip-waiting` を送り、入れ替わったら（`controllerchange`）このタブだけ
 *   読み込み直す。読み込み直したあとは「新しい版にしました」（`sessionStorage` の印で、そのタブだけ）。
 * - 「あとで」はその起動の間は出さない（`updLater`）。待っている版は、このアプリのタブとウィンドウがすべて閉じたら入る
 *   （Service Worker の更新の仕組みに任せる）。
 * - 別のタブが入れ替えたときは、このタブは古い版のまま動いているので、帯を出す（押せば読み込み直すだけ）。
 * - 新しい版を見に行くのは、ブラウザに任せる（開いたとき）ほか、画面がまた見えたときとオンラインに戻ったとき、前に
 *   見てから1時間たっていれば（何も起きなければ何もしない、idle）。
 * - 古い版のまま開いているタブが、まだ読んでいない部品を読めなかったとき（その間に2回以上入れ替わり、その版のキャッシュが
 *   もう無い。Vite の `vite:preloadError`）は、「あとで」を選んでいても帯を出し直す（何も言わずに開かないままにしない）。
 */
import { watch } from 'vue';
import type { Dashboard } from '../store/store';

export const UPDATED_KEY = 'lgd.updated';
/** How long after the last look a visible / online event looks for a new version again. */
export const CHECK_EVERY_MS = 60 * 60 * 1000;
/** If the new version never takes over after 「再読み込み」, reload anyway after this long. */
export const TAKEOVER_WAIT_MS = 4000;

type Listener = (e: Event) => void;
type Target = { addEventListener(type: string, fn: Listener): void; removeEventListener(type: string, fn: Listener): void };
export type SwWorker = Target & { state: string; postMessage(msg: unknown): void };
export type SwRegistration = Target & { waiting: SwWorker | null; installing: SwWorker | null; update(): Promise<unknown> };
export type SwContainer = Target & { controller: { postMessage(msg: unknown): void } | null; register(url: string, opts: { scope: string }): Promise<SwRegistration> };

export type PwaHost = {
  /** `navigator.serviceWorker` in a production build; null elsewhere (development, tests, no support). */
  container: SwContainer | null;
  url: string;
  scope: string;
  reload: () => void;
  session: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** window: `online`; document: `visibilitychange` */
  win: Target;
  doc: Target & { visibilityState: string };
  now: () => number;
  /** `navigator.storage` */
  storage?: { persisted?: () => Promise<boolean>; persist?: () => Promise<boolean> } | undefined;
  /** Opened as an installed app (display-mode). */
  isApp: boolean;
  /** The fonts this page has loaded (`.woff2` addresses): kept by the first install, which came after them. */
  usedFonts?: () => string[];
  /** `navigator.setAppBadge` / `clearAppBadge` where the browser has them. */
  badge?: { set: (n: number) => Promise<void>; clear: () => Promise<void> } | undefined;
};

let applyFn: (() => boolean) | null = null;
/** 「再読み込み」 of the 新しい版の帯: true when a real new version was waiting (and the page reloads). */
export function applyUpdate(): boolean {
  return applyFn ? applyFn() : false;
}

/**
 * 保存の永続化（実装ガイド 7.2「保存」）. Asked only when opened as an installed app: Firefox asks the user in a browser
 * tab, and an app is where the records live for good (deferred.md: 出す場面を決めてから).
 */
export async function askPersist(host: Pick<PwaHost, 'storage' | 'isApp'>): Promise<boolean | null> {
  const s = host.storage;
  if (!host.isApp || !s?.persist) return null;
  try {
    if (s.persisted && await s.persisted()) return true;
    return await s.persist();
  } catch { return null; }
}

export function startPwa(d: Dashboard, host: PwaHost, opts: { unread?: () => number } = {}): () => void {
  const cleanups: (() => void)[] = [];
  try {
    if (host.session?.getItem(UPDATED_KEY)) {
      host.session.removeItem(UPDATED_KEY);
      d.toast('新しい版にしました', 'ok');
    }
  } catch { /* storage refused */ }
  void askPersist(host);

  if (host.badge && opts.unread) {
    const badge = host.badge;
    const unread = opts.unread;
    cleanups.push(watch(unread, (n) => { void (n > 0 ? badge.set(n) : badge.clear()).catch(() => undefined); }, { immediate: true }));
  }

  const c = host.container;
  if (!c) return () => { cleanups.forEach(f => { f(); }); };

  let reg: SwRegistration | null = null;
  let controlled = !!c.controller;
  let requested = false;
  let pending = false;
  let lastCheck = host.now();
  let takeover: ReturnType<typeof setTimeout> | undefined;

  const show = (): void => { pending = true; d.ui.upd = true; };
  const reload = (): void => { clearTimeout(takeover); host.reload(); };
  /** 「新しい版にしました」 after the reload: only when this tab really runs the new version then. */
  const markUpdated = (): void => {
    try { host.session?.setItem(UPDATED_KEY, '1'); } catch { /* storage refused: no toast after the reload */ }
  };
  const listen = (t: Target, type: string, fn: Listener): void => {
    t.addEventListener(type, fn);
    cleanups.push(() => { t.removeEventListener(type, fn); });
  };

  listen(c, 'controllerchange', () => {
    // The first install takes the page (clients.claim): nothing new for the user. The fonts this page loaded before it
    // came are handed over so the next offline start has them too.
    if (!controlled) {
      controlled = true;
      try { c.controller?.postMessage({ type: 'keep-fonts', urls: host.usedFonts?.() ?? [] }); } catch { /* ignore */ }
      return;
    }
    if (requested) { markUpdated(); reload(); } else show();
  });

  const watchInstall = (r: SwRegistration): void => {
    listen(r, 'updatefound', () => {
      const w = r.installing;
      if (!w) return;
      listen(w, 'statechange', () => { if (w.state === 'installed' && c.controller) show(); });
    });
  };

  c.register(host.url, { scope: host.scope }).then((r) => {
    reg = r;
    if (r.waiting && c.controller) show();
    watchInstall(r);
  }).catch(() => { /* no service worker here (private mode, file://…): the app works without it */ });

  const check = (): void => {
    if (!reg || host.now() - lastCheck < CHECK_EVERY_MS) return;
    lastCheck = host.now();
    reg.update().catch(() => undefined);
  };
  listen(host.doc, 'visibilitychange', () => { if (host.doc.visibilityState === 'visible') check(); });
  listen(host.win, 'online', check);
  // A part of the old version is gone (two or more versions came since this tab opened): ask for the reload again. The front
  // view that failed is left empty with its scrim over the band (the first tap would only close it): close it first, back to
  // the board (not to the sheet it was opened from, whose scrim covers the band too). The history follows (shell/history.ts).
  listen(host.win, 'vite:preloadError', () => {
    if (d.ui.big) Object.assign(d.ui, { big: null, temp: null, ret: null, panel: 'none', sel: null });
    d.ui.updLater = false;
    show();
  });

  applyFn = () => {
    if (!pending) return false;
    const w = reg?.waiting;
    if (w) {
      requested = true;
      w.postMessage({ type: 'skip-waiting' });
      // Never taken over: reload all the same, without 「新しい版にしました」 (the version may still wait).
      takeover = setTimeout(reload, TAKEOVER_WAIT_MS);
    } else {
      // Another tab took the new version already: the reload runs it.
      markUpdated();
      reload();
    }
    return true;
  };
  cleanups.push(() => { applyFn = null; clearTimeout(takeover); });
  return () => { cleanups.forEach(f => { f(); }); };
}
