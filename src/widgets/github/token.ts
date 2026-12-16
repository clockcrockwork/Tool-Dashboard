/**
 * GitHub のトークン（P4c、利用者の決定 2026-12-15）: この端末の保存先にだけ置く。書き出し・読み込み・ほかの端末には入れない
 * （受け渡しの鍵と同じ扱い）。アプリでは localStorage の `lgd.rt:gh`（保存データの区画 `lgd.v1:` とは別）。
 *
 * - 送り先は GitHub の API（`GITHUB_API`）だけ。設定の画面にも書き戻さない（保存済みかどうかだけを出す）。
 * - この端末の GitHub PR のウィジェットすべてで使う。「初期状態に戻す」で消す。
 * - `version` は入れ直す・消すたびに増える。取得のキーに入れて取り直す（トークンそのものはキーに入れない）.
 */
import { reactive } from 'vue';

export type TokenStore = Readonly<{ get: () => string; set: (v: string) => void; clear: () => void }>;

export const TOKEN_KEY_NAME = 'lgd.rt:gh';

export function memoryTokenStore(): TokenStore {
  let v = '';
  return { get: () => v, set: (x) => { v = x; }, clear: () => { v = ''; } };
}

/** The app's store in `storage` (localStorage). Unreadable or full: this tab's memory only. */
export function storageTokenStore(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): TokenStore {
  const mem = memoryTokenStore();
  return {
    get: () => { try { return storage.getItem(TOKEN_KEY_NAME) ?? mem.get(); } catch { return mem.get(); } },
    set: (x) => { mem.set(x); try { storage.setItem(TOKEN_KEY_NAME, x); } catch { /* this tab only */ } },
    clear: () => { mem.clear(); try { storage.removeItem(TOKEN_KEY_NAME); } catch { /* nothing kept */ } },
  };
}

let store: TokenStore = memoryTokenStore();
/** Whether a token is kept, and a counter that changes with it (reactive; the token itself is not here). */
export const githubToken = reactive({ has: false, version: 0 });

/** The app sets the device store (`main.ts`); tests and stories keep memory. */
export function setTokenStore(s: TokenStore): void {
  store = s;
  githubToken.has = !!s.get();
  githubToken.version++;
}
/** The token to send (only the adapter reads it). */
export function readToken(): string {
  return store.get();
}
export function saveToken(v: string): void {
  store.set(v.trim());
  githubToken.has = true;
  githubToken.version++;
}
export function clearToken(): void {
  store.clear();
  githubToken.has = false;
  githubToken.version++;
}
