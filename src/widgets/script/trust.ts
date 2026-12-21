/**
 * 確かめたコード（P4e、#16 の受け入れ条件、利用者の決定 2026-12-21「確認を押すまでは確かめていない」）.
 *
 * - **この端末で書いた・確かめたコード**だけを実行してよいものにする。見本（`initialScripts`）と ＋ の新しいコード（`NEW_CODE`）、
 *   それを**この端末で**書き換えたものは確かめたもの。読み込んだ書き出し・ほかから来たコードは、確かめる画面で中身を見て
 *   「実行する」を押すまで確かめていない（その間に書き換えても確かめていないまま）。
 * - 覚えるのはコードの SHA-256 だけ（中身は覚えない）。アプリでは localStorage の `lgd.rt:scr`（保存データの区画 `lgd.v1:` とは別。
 *   書き出し・読み込み・ほかの端末には入れない。同じ端末のタブで共有）。最後に使った順に 500 件まで（あふれた古いものは、次に
 *   実行するときにもう一度確かめる）。
 * - 書き換えの途中のコードも覚える（再読み込みのあとも自分のコードを確かめ直さないため）。同じ書き換えの続きで覚えた途中のものは、
 *   次を覚えたときに消す。
 * - 確かめていないコードは Alt+1〜9 の対象にしない（`status.ts`）。
 * - 読めない・書けない（容量・ブロック）ときはこのタブのメモリだけ（再読み込みで確かめ直す。安全な側）。テストと Storybook もメモリ。
 */
import { reactive } from 'vue';
import { NEW_CODE, initialScripts } from './script';

export const TRUST_KEY_NAME = 'lgd.rt:scr';
const KEEP_MAX = 500;

/** Hashes of trusted code with when they were last used. */
export type TrustStore = Readonly<{
  has: (h: string) => boolean;
  /** Adds or touches `h`. */
  add: (h: string, at: number) => void;
  remove: (h: string) => void;
}>;

export function memoryTrustStore(): TrustStore {
  const m = new Map<string, number>();
  return { has: h => m.has(h), add: (h, at) => { m.set(h, at); }, remove: (h) => { m.delete(h); } };
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
const isHash = (k: string): boolean => /^[0-9a-f]{64}$/.test(k);

/** The device store in `storage` (localStorage). The storage is read each time, so a hash another tab added counts at once. */
export function storageTrustStore(storage: StorageLike): TrustStore {
  const local = memoryTrustStore();
  const read = (): Map<string, number> => {
    const out = new Map<string, number>();
    try {
      const v: unknown = JSON.parse(storage.getItem(TRUST_KEY_NAME) ?? '{}');
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [k, t] of Object.entries(v)) if (isHash(k) && typeof t === 'number' && Number.isFinite(t)) out.set(k, t);
      }
    } catch { /* unreadable: nothing kept */ }
    return out;
  };
  const write = (m: Map<string, number>): void => {
    const kept = [...m].sort((a, b) => b[1] - a[1]).slice(0, KEEP_MAX);
    try { storage.setItem(TRUST_KEY_NAME, JSON.stringify(Object.fromEntries(kept))); } catch { /* this tab's memory only */ }
  };
  return {
    has: h => local.has(h) || read().has(h),
    add: (h, at) => {
      local.add(h, at);
      const m = read();
      m.set(h, at);
      write(m);
    },
    remove: (h) => {
      local.remove(h);
      const m = read();
      if (m.delete(h)) write(m);
    },
  };
}

/** SHA-256 of the code (hex). Null when this browser cannot hash here (then only this tab's memory counts). */
export async function codeHash(code: string): Promise<string | null> {
  try {
    const sub = globalThis.crypto?.subtle;
    if (!sub) return null;
    const b = await sub.digest('SHA-256', new TextEncoder().encode(code));
    return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

const BUILTIN: ReadonlySet<string> = new Set([NEW_CODE, ...initialScripts().items.map(x => x.code)]);
/** The samples and the code of a new script are written by this app. */
export const builtinCode = (code: string): boolean => BUILTIN.has(code);

type Trust = 'yes' | 'no' | 'unknown';
/** Per script (`<配置ID>\n<スクリプトID>`): the code last seen and what is known about it. */
type Item = {
  code: string;
  trust: Trust;
  /** While unknown: the code before the first edit (the edits count as trusted if that was). */
  base: string | null;
  seq: number;
};

let store: TrustStore = memoryTrustStore();
const items = new Map<string, Item>();
/** Changes whenever what is known changes (the widget reads it to say 「確かめていません」). */
export const trustSeen = reactive({ v: 0 });
let clock: () => number = () => Date.now();

const keyOf = (id: string, sid: string): string => id + '\n' + sid;
function itemOf(k: string, code: string): Item {
  const it = items.get(k);
  if (it && it.code === code) return it;
  const fresh: Item = { code, trust: builtinCode(code) ? 'yes' : 'unknown', base: null, seq: (it?.seq ?? 0) + 1 };
  items.set(k, fresh);
  return fresh;
}
function bump(): void { trustSeen.v++; }

/** Hashes a chain of edits added (the latest only: the one before is removed when the next is added). */
const chainAdded = new Map<string, string>();
/** Per script, so the hashes of quick edits are added and removed in the order of the edits. */
const queue = new Map<string, Promise<void>>();

/** Remembers `code` as trusted on this device; `chain`: an edit (replaces the hash the edit before added). */
function remember(k: string, code: string, chain: boolean): void {
  const s = store;
  const p = (queue.get(k) ?? Promise.resolve()).then(async () => {
    const h = await codeHash(code);
    if (!h || s !== store) return;
    const had = s.has(h);
    s.add(h, clock());
    if (!chain) { chainAdded.delete(k); return; }
    const old = chainAdded.get(k);
    if (old && old !== h) s.remove(old);
    if (had) chainAdded.delete(k); else chainAdded.set(k, h);
  });
  queue.set(k, p.catch(() => { /* kept in memory only */ }));
}
/** Tests: the remembered hashes are written. */
export async function trustSettled(): Promise<void> {
  await Promise.all([...queue.values()]);
}

/** What is known now without waiting (null: not known yet; `checkTrust` finds out). */
export function trustNow(id: string, sid: string, code: string): boolean | null {
  if (builtinCode(code)) return true;
  const it = items.get(keyOf(id, sid));
  if (!it || it.code !== code || it.trust === 'unknown') return null;
  return it.trust === 'yes';
}

/** Whether the code may run without asking: written or confirmed on this device. */
export async function checkTrust(id: string, sid: string, code: string): Promise<boolean> {
  const k = keyOf(id, sid);
  const it = itemOf(k, code);
  if (it.trust === 'yes') return true;
  const seq = it.seq;
  const h = await codeHash(code);
  let ok = !!h && store.has(h);
  const base = it.base;
  if (!ok && base !== null) {
    const hb = builtinCode(base) ? 'builtin' : await codeHash(base);
    ok = hb === 'builtin' || (!!hb && store.has(hb));
  }
  if (ok && h) store.add(h, clock());
  const now = items.get(k);
  if (now && now.seq === seq) {
    now.trust = ok ? 'yes' : 'no';
    now.base = null;
    bump();
  }
  return ok;
}

/** The code changed on this device (typing, pasting): trust follows from the code before (`prev`). */
export function noteEdit(id: string, sid: string, prev: string, next: string): void {
  if (prev === next) return;
  const k = keyOf(id, sid);
  const it = itemOf(k, prev);
  const was = it.trust;
  const base = was === 'unknown' ? it.base ?? prev : null;
  items.set(k, { code: next, trust: builtinCode(next) ? 'yes' : was, base, seq: it.seq + 1 });
  if (was === 'yes') remember(k, next, true);
  bump();
}

/** 「実行する」 in the confirmation: this code is now trusted on this device. */
export function confirmCode(id: string, sid: string, code: string): void {
  const k = keyOf(id, sid);
  const it = itemOf(k, code);
  items.set(k, { ...it, trust: 'yes', base: null, seq: it.seq + 1 });
  remember(k, code, false);
  bump();
}

/** The app sets the device store (`main.ts`); tests and stories keep memory. */
export function setTrustStore(s: TrustStore, now?: () => number): void {
  store = s;
  if (now) clock = now;
  items.clear();
  chainAdded.clear();
  queue.clear();
  bump();
}
/** Tests. */
export function resetTrust(): void {
  setTrustStore(memoryTrustStore(), () => Date.now());
}
