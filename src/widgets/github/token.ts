/**
 * GitHub のトークン（P4c、利用者の決定 2026-12-15）: この端末の保存先にだけ置く。書き出し・読み込み・ほかの端末には入れない
 * （受け渡しの鍵と同じ扱い）。アプリでは localStorage の `lgd.rt:gh`（保存データの区画 `lgd.v1:` とは別）。
 *
 * - 送り先は GitHub の API（`GITHUB_API`）だけ。設定の画面にも書き戻さない（保存済みかどうかだけを出す）。
 * - この端末の GitHub PR のウィジェットすべてで使う。「初期状態に戻す」で消す。
 * - `version` は入れ直す・消すたびに増える。取得のキーに入れて取り直す（トークンそのものはキーに入れない）.
 */
import { reactive } from 'vue';

/** `watch`: calls `fn` when another tab changed the kept token (the app's store); returns the stop. */
export type TokenStore = Readonly<{ get: () => string; set: (v: string) => void; clear: () => void; watch?: (fn: () => void) => () => void }>;

export const TOKEN_KEY_NAME = 'lgd.rt:gh';

export function memoryTokenStore(): TokenStore {
  let v = '';
  return { get: () => v, set: (x) => { v = x; }, clear: () => { v = ''; } };
}

type StorageEvents = Pick<Window, 'addEventListener' | 'removeEventListener'>;

/**
 * The app's store in `storage` (localStorage). The storage is the truth: a token another tab cleared is not sent from
 * this tab's memory (review 2026-12-16 #46). Only while this tab could not write it (full, blocked) is the token kept
 * in this tab's memory. `events`: the window, to follow the other tabs (`storage` events).
 */
export function storageTokenStore(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, events?: StorageEvents): TokenStore {
  const mem = memoryTokenStore();
  /** This tab could not write the token (it is in `mem` only). */
  let local = false;
  const read = (): string | null => { try { return storage.getItem(TOKEN_KEY_NAME); } catch { return null; } };
  const base: TokenStore = {
    get: () => (local ? mem.get() : read() ?? ''),
    set: (x: string) => {
      mem.set(x);
      try { storage.setItem(TOKEN_KEY_NAME, x); local = false; } catch { local = true; }
    },
    clear: () => {
      mem.clear();
      local = false;
      try { storage.removeItem(TOKEN_KEY_NAME); } catch { /* nothing kept */ }
    },
  };
  if (!events) return base;
  return {
    ...base,
    watch: (fn: () => void) => {
      const h = (e: StorageEvent): void => {
        if (e.key !== TOKEN_KEY_NAME && e.key !== null) return;
        // Another tab saved or cleared it: the storage wins over what only this tab kept.
        mem.clear();
        local = false;
        fn();
      };
      events.addEventListener('storage', h as EventListener);
      return () => { events.removeEventListener('storage', h as EventListener); };
    },
  };
}

let store: TokenStore = memoryTokenStore();
let unwatch: (() => void) | null = null;
/** Whether a token is kept, and a counter that changes with it (reactive; the token itself is not here). */
export const githubToken = reactive({ has: false, version: 0 });

const changed = (): void => {
  githubToken.has = !!store.get();
  githubToken.version++;
};

/** The app sets the device store (`main.ts`); tests and stories keep memory. Follows other tabs when the store can. */
export function setTokenStore(s: TokenStore): void {
  unwatch?.();
  store = s;
  unwatch = s.watch?.(changed) ?? null;
  changed();
}
/** The token to send (only the adapter reads it). */
export function readToken(): string {
  return store.get();
}
export function saveToken(v: string): void {
  store.set(v.trim());
  changed();
}
export function clearToken(): void {
  store.clear();
  changed();
}
