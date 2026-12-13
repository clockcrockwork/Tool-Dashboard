/**
 * 非同期の記録の保存先 (実装ガイド 7.5「保存先」, review #7) — the minimal boundary for large records.
 *
 * 設定と小さな記録は区画ごとに localStorage へ同期で保存する（`persist.ts`）。画像・会話・表・スクリプトのように大きくなる記録は
 * localStorage に入れず、ここ（IndexedDB）に分ける。スケッチの線（`<配置ID>:strokes`、P2b）が使い、P2 で受け渡し・AIチャット・表・スクリプトが使う（録音と画像変換の画像は
 * 実装ガイド 6章で「保存しない」ので、ここに置くかどうかは P2 のその分類で決める）。
 *
 * - 境界は `RecordStore`（`get` / `set` / `delete` / `keys(prefix)`、どれも Promise）。キーは配置 ID で始める（`share:…`、`table#2:…`）。
 *   値は structured clone できるもの（Blob・ArrayBuffer・素のオブジェクト）。Vue の reactive は `toRaw` してから渡す。
 *   `set` は呼んだ時点の値を写して保存する（あとで元の値を書き換えても、保存される値は変わらない）。
 * - 保存の順番: 同じキーへの書き込み（`set`・`delete`）は呼んだ順に1つずつ行い、最後に呼んだものが残る（後勝ち）。遅れて終わった古い
 *   書き込みが新しい値を上書きすることはない。`get` と `keys` はそれまでに呼んだ書き込みが終わってから読む。
 * - 失敗: どの操作も失敗すると Promise を reject し、`onError` にも知らせる（容量不足・IndexedDB が使えない環境など）。失敗した
 *   書き込みのあとの書き込みは止めずに続ける。アプリ（`main.ts`）は `toastRecordErrors` で、キーの配置 ID の名前を使った警告の
 *   トースト（「スケッチを保存できませんでした」「スケッチを読み込めませんでした」）にする。
 * - 実装は2つ: `idbBackend()`（IndexedDB、Dexie。Dexie は最初の操作のときに読み込む）と `memoryBackend()`（テスト用）。
 *   `createRecords(backend)` が順番と失敗の扱いを足す。
 * - タブ間（P3d）: 書き込みが成功したら、そのキーを `channel`（アプリでは BroadcastChannel `lgd-records`）で他のタブに知らせる。
 *   受け取ったタブは `watch` の聞き手（各部品の入れ物）に伝え、聞き手が読み直す（書き戻さない）。同じタブの中で書き換えた
 *   とき（ファイルからの読み込み）は `changed(keys)` で自分の聞き手にだけ伝える。
 * - 書けなかった記録（P3d、利用者の決定 2026-12-09「保存エラー」）: 失敗した `set` の値を、そのキーの次の書き込みが通るまで持つ
 *   （`failing()`、変わるたびに `onFailing`）。`retry()` がまだ書けていない値をもう一度書く。Dashboard は保存の問題の帯に数える。
 *   書けていない値も、このタブでは `get`・`keys` で読める（帯の「ファイルに保存」で書き出せる）。
 * - 書き出し・読み込み（P3d）は Dashboard（`exportAll` / `importAll`）が `keys`・`get`・`set` で行う。`navigator.storage.persist()` は
 *   まだ求めない（Firefox では許可の確認が出るため、出す場面を決めてから）。
 *   鍵・認証情報はここにも保存しない。保存しないもの（録音・画像変換の画像・現在地・スクリプトの結果・会話保存オフの会話・生成途中の応答）
 *   はここにも書かない（`src/widgets/README.md`）。
 */
import type { DexieOptions } from 'dexie';
import { isInstanceId, nameOf } from '../registry/instances';

export type RecordOp = 'get' | 'set' | 'delete' | 'keys';
export type RecordError = Readonly<{ op: RecordOp; key: string; error: unknown }>;

/** A raw async key-value store (IndexedDB, memory). `createRecords` adds ordering and error reporting on top. */
export interface RecordBackend {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  /** Keys that start with `prefix` ('' = all), in key order. */
  keys(prefix: string): Promise<string[]>;
}

/** How the tabs tell each other which key changed (the app: a BroadcastChannel; tests: a fake bus). */
export type RecordChannel = Readonly<{ post: (key: string) => void; listen: (fn: (key: string) => void) => void }>;

/** The store widgets use for large records. */
export interface RecordStore {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(prefix?: string): Promise<string[]>;
  /** Resolves when every write called so far has finished (succeeded or failed). */
  settled(): Promise<void>;
  /** Called once for each failed operation, in addition to the rejected Promise. */
  onError: ((e: RecordError) => void) | null;
  /** Listens to keys changed by another tab, or by `changed` in this tab. Returns the stop function. */
  watch(fn: (key: string) => void): () => void;
  /** Tells this tab's listeners that `keys` were replaced here (a file was read): they read them again. */
  changed(keys: readonly string[]): void;
  /** Keys whose last write failed and has not been written since. */
  failing(): number;
  /** Writes again what is still failing. True when nothing is left. */
  retry(): Promise<boolean>;
  /** Called when `failing()` changes. */
  onFailing: (() => void) | null;
  /**
   * How many writes (`set`/`delete`) this tab has asked for so far: tells whether a large record was changed here since
   * (「元に戻す」 after a reading asks first, review 2026-12-10 #36).
   */
  writes(): number;
}

/**
 * A large record a kind keeps, by key suffix (`WIDGET_RECORDS`, P3d): what an export carries and how a file's record is
 * checked. `clean` returns the value in this build's shape, or undefined when it cannot be read.
 */
export type RecordKind = Readonly<{
  kind: string;
  clean: (raw: unknown) => unknown;
  /**
   * The setting that turns keeping the record off (the chat's 「会話を保存」, `keep`). When it is off now, putting back the
   * state before a reading keeps it off and does not bring the record back (review 2026-12-10 #36).
   */
  keepOff?: string;
}>;

export type RecordsOptions = Readonly<{ onError?: (e: RecordError) => void; channel?: RecordChannel }>;

/** The tabs' channel of the app (none where BroadcastChannel is missing). */
export function broadcastChannel(name = 'lgd-records'): RecordChannel | undefined {
  if (typeof BroadcastChannel === 'undefined') return undefined;
  const bc = new BroadcastChannel(name);
  return {
    post: (key) => { try { bc.postMessage(key); } catch { /* closed */ } },
    listen: (fn) => { bc.onmessage = (e: MessageEvent) => { if (typeof e.data === 'string') fn(e.data); }; },
  };
}

/** The notice of a failed operation, named after the placement its key starts with (「スケッチを保存できませんでした」). */
export function recordErrorText(e: RecordError, name0: (id: string) => string = nameOf): string {
  const id = e.key.split(':')[0] ?? '';
  const name = isInstanceId(id) ? name0(id) : '記録';
  if (e.op === 'get' || e.op === 'keys') return name + 'を読み込めませんでした';
  const full = e.error instanceof Error || e.error instanceof DOMException ? e.error.name === 'QuotaExceededError' : false;
  return (full ? '容量がいっぱいで、' : '') + name + 'を保存できませんでした';
}

/** What `toastRecordErrors` needs of the Dashboard. */
export type RecordNoticeTarget = {
  toast: (text: string, kind: 'warn') => unknown;
  /** The placement's name (「表 2」, P3e). */
  nameOf: (id: string) => string;
  readonly ui: { readonly toasts: readonly { readonly text: string; readonly out?: boolean }[] };
};

/**
 * Reports every failure of `rs` as a warning toast (`recordErrorText`). The same text is not stacked while it is on screen
 * (a sketch saved on every stroke end would otherwise repeat it). Keys of the app's own (`@before-import`, not a placement's)
 * are not shown here: their user says what it means (`Dashboard.importAll`). Returns the store.
 */
export function toastRecordErrors(rs: RecordStore, d: RecordNoticeTarget): RecordStore {
  rs.onError = (e) => {
    if (e.key.startsWith('@')) return;
    const text = recordErrorText(e, id => d.nameOf(id));
    if (!d.ui.toasts.some(t => t.text === text && !t.out)) d.toast(text, 'warn');
  };
  return rs;
}

const NONE = Symbol('none');

/** Adds the ordering and failure rules above to a backend. */
export function createRecords(backend: RecordBackend, opts: RecordsOptions = {}): RecordStore {
  /** Per key: the last queued write; it never rejects (failures are reported on the caller's Promise). */
  const tails = new Map<string, Promise<void>>();
  const fail = (op: RecordOp, key: string, error: unknown): never => {
    try { rs.onError?.({ op, key, error }); } catch { /* a broken listener must not hide the failure */ }
    throw error;
  };
  const after = (key: string): Promise<void> => tails.get(key) ?? Promise.resolve();
  const listeners = new Set<(key: string) => void>();
  const tell = (key: string): void => { for (const fn of [...listeners]) { try { fn(key); } catch { /* a broken listener must not stop the others */ } } };
  opts.channel?.listen(tell);
  /** Per key: the value of the last failed `set` (`undefined` value never happens: structuredClone of a set value). */
  const failed = new Map<string, unknown>();
  const setFailed = (key: string, v: unknown): void => {
    const had = failed.size;
    if (v === NONE) failed.delete(key); else failed.set(key, v);
    if (failed.size !== had) { try { rs.onFailing?.(); } catch { /* ignore */ } }
  };
  let writes = 0;
  const write = (op: 'set' | 'delete', key: string, run: () => Promise<void>, value: unknown = NONE): Promise<void> => {
    writes++;
    const p = after(key).then(run).then(() => {
      setFailed(key, NONE);
      opts.channel?.post(key);
    }, (e: unknown) => {
      if (op === 'set') setFailed(key, value);
      return fail(op, key, e);
    });
    const tail = p.then(() => undefined, () => undefined);
    tails.set(key, tail);
    void tail.then(() => { if (tails.get(key) === tail) tails.delete(key); });
    return p;
  };
  const rs: RecordStore = {
    onError: opts.onError ?? null,
    onFailing: null,
    watch: (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    changed: (keys) => { for (const k of keys) tell(k); },
    failing: () => failed.size,
    writes: () => writes,
    retry: async () => {
      await Promise.all([...failed].map(([k, v]) => rs.set(k, v).catch(() => undefined)));
      return failed.size === 0;
    },
    // A value not written yet (its write failed) is what this tab has: it is read back (and exported) as it is.
    get: <T>(key: string) => after(key).then(() => (failed.has(key) ? structuredClone(failed.get(key)) : backend.get(key)))
      .then(v => v as T | undefined, (e: unknown) => fail('get', key, e)),
    set: (key, value) => {
      let copy: unknown;
      try { copy = structuredClone(value); } catch (e) { return Promise.reject(e as Error).catch((x: unknown) => fail('set', key, x)); }
      return write('set', key, () => backend.set(key, copy), copy);
    },
    delete: key => write('delete', key, () => backend.delete(key)),
    keys: (prefix = '') => rs.settled().then(() => backend.keys(prefix))
      .then(ks => [...new Set([...ks, ...[...failed.keys()].filter(k => k.startsWith(prefix))])].sort(), (e: unknown) => fail('keys', prefix, e)),
    settled: () => Promise.all([...tails.values()]).then(() => undefined),
  };
  return rs;
}

/** In-memory backend (tests, environments without IndexedDB). Values are copied in and out like IndexedDB does. */
export function memoryBackend(init: Readonly<Record<string, unknown>> = {}): RecordBackend & { readonly map: Map<string, unknown> } {
  const map = new Map<string, unknown>(Object.entries(init));
  return {
    map,
    get: key => Promise.resolve(map.has(key) ? structuredClone(map.get(key)) : undefined),
    set: (key, value) => { map.set(key, structuredClone(value)); return Promise.resolve(); },
    delete: key => { map.delete(key); return Promise.resolve(); },
    keys: prefix => Promise.resolve([...map.keys()].filter(k => k.startsWith(prefix)).sort()),
  };
}

/** Channels of tabs over one in-memory bus (tests). Like BroadcastChannel, a message is not delivered to the channel that posted it. */
export function memoryBus(): () => RecordChannel {
  const all: { fn: ((key: string) => void) | null }[] = [];
  return () => {
    const me: { fn: ((key: string) => void) | null } = { fn: null };
    all.push(me);
    return { post: (key) => { for (const o of all) if (o !== me) o.fn?.(key); }, listen: (fn) => { me.fn = fn; } };
  };
}

export type IdbOptions = Readonly<{
  /** Database name (default `lgd-records`). */
  name?: string;
  /** IndexedDB implementation (tests pass `fake-indexeddb`); default: the browser's. */
  indexedDB?: DexieOptions['indexedDB'];
  IDBKeyRange?: DexieOptions['IDBKeyRange'];
}>;

type Row = { k: string; v: unknown };
type RowTable = {
  get: (k: string) => PromiseLike<Row | undefined>;
  put: (row: Row) => PromiseLike<unknown>;
  delete: (k: string) => PromiseLike<unknown>;
  where: (index: string) => { startsWith: (p: string) => { primaryKeys: () => PromiseLike<string[]> } };
  toCollection: () => { primaryKeys: () => PromiseLike<string[]> };
};

/**
 * IndexedDB backend (Dexie). One object store `rec` of `{k, v}` rows keyed by `k`. Dexie is loaded on the first
 * operation, so pages that never use large records do not load it; if loading or opening fails, the operation fails
 * (reported through `createRecords`) and the next operation tries again.
 */
export function idbBackend(opts: IdbOptions = {}): RecordBackend & { close: () => Promise<void> } {
  let opening: Promise<{ table: RowTable; close: () => void }> | null = null;
  const open = (): Promise<{ table: RowTable; close: () => void }> => {
    opening ??= import('dexie').then(m => {
      const Dexie = m.default;
      const db = new Dexie(opts.name ?? 'lgd-records', {
        ...(opts.indexedDB ? { indexedDB: opts.indexedDB } : {}),
        ...(opts.IDBKeyRange ? { IDBKeyRange: opts.IDBKeyRange } : {}),
      });
      db.version(1).stores({ rec: 'k' });
      return db.open().then(() => ({ table: db.table<Row, string>('rec') as unknown as RowTable, close: () => { db.close(); } }));
    }).catch((e: unknown) => { opening = null; throw e; });
    return opening;
  };
  return {
    get: async key => (await (await open()).table.get(key))?.v,
    set: async (key, value) => { await (await open()).table.put({ k: key, v: value }); },
    delete: async key => { await (await open()).table.delete(key); },
    keys: async prefix => {
      const t = (await open()).table;
      return [...await (prefix ? t.where('k').startsWith(prefix) : t.toCollection()).primaryKeys()];
    },
    close: async () => { if (opening) (await opening).close(); opening = null; },
  };
}
