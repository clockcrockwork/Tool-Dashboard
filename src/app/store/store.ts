/**
 * Dashboard store. One reactive state for the shell (boards, sheets, toasts, history) plus one
 * `{cfg, data}` section per placement. Ported from the prototype component (design/claude-design/Main.dc.html).
 * Components get it through `useDash()` (provide/inject); widgets read their own section through `useWidget()`.
 *
 * IDs: registry entries are keyed by kind (`links`); everything a placement owns — layout entries, settings, records,
 * the saved section `w:<配置ID>` — is keyed by placement ID (`links`, `links#2`). See `registry/instances.ts`.
 * Saving: see the header of `persist.ts` (versions, locked sections, writing only changed sections).
 */
import { computed, reactive, watch, type ComputedRef, type WatchStopHandle } from 'vue';
import { REGISTRY, fieldDefault, type FieldValue, type Size, type WidgetDef } from '../registry/registry';
import { defOf, instanceNo, isInstanceId, kindOf, nameOf, nextInstanceId, sortInstances } from '../registry/instances';
import { computeLayout, isFullScreen, sizeOf, type Layout, type Pin } from '../layout/layout';
import { ACCENTS, defaultGlobal, defaultUi, renumber } from './defaults';
import {
  EXPORT_FORMAT, EXPORT_VERSION, GLOBAL_KEY, GLOBAL_VERSION, SECTION_VERSION, WIDGET_KEY_PREFIX, parseGlobalSection,
  parseWidgetSection, readGlobal, readWidget, sanitizeCfg, sanitizeGlobal, widgetKey,
  type LockReason, type SectionStore, type WidgetSection,
} from './persist';
import { NAME_KEY, SRC_KEY, checkField, envelopeHeader } from './validate';
import { backStep } from './back';
import type { RecordKind, RecordStore } from './records';
import type { DialogSpec, GlobalSection, GlobalSettings, Panel, Toast, ToastAct, ToastKind, UiState, WidgetCfg, WidgetDataDef } from './types';

export type { WidgetDataDef } from './types';

export type Env = {
  width: number;
  height: number;
  fontScale: number;
  sat: number;
  sab: number;
  prefersDark: boolean;
  finePointer: boolean;
};

export type DashOptions = Readonly<{
  store: SectionStore;
  /** Record definitions keyed by kind (`WIDGET_DATA`). */
  dataDefs: Readonly<Record<string, WidgetDataDef<unknown>>>;
  now?: () => number;
  /** Timer hooks (tests). */
  setTimeout?: (fn: () => void, ms: number) => unknown;
  /**
   * Kinds that have an implementation (`Object.keys(WIDGETS)`). Other kinds are listed and can be opened, but show
   * 「準備中」 and are not placed (review #9). Omitted: every kind counts as implemented (store-only tests).
   */
  implemented?: Iterable<string>;
  /** 非同期の記録の保存先 for large records (`createRecords(idbBackend())`, review #7). Omitted: none (null). */
  records?: RecordStore;
  /** Large records by key suffix (`WIDGET_RECORDS`): what an export carries and how a file's record is checked (P3d). */
  recordKinds?: Readonly<Record<string, RecordKind>>;
}>;

/**
 * Everything a reading (import) replaces, taken before it is applied: the global section, every placement's settings
 * and record, the saved bytes of every section (locked ones included) and the shared undo history (review #3).
 */
export type SectionSnapshot = Readonly<{
  g: string;
  cfg: string;
  data: string;
  bytes: ReadonlyMap<string, string>;
  saved: Readonly<Record<string, string>>;
  pending: ReadonlyMap<string, string>;
  locked: ReadonlyMap<string, { reason: LockReason; raw: unknown }>;
  hist: readonly string[];
  page: number;
}>;

/** 「人前では隠す」 of one placement: its own setting, else the kind's default `priv` (仕様書 3章; not `vd`). */
export function veilSetting(cfg: Readonly<Record<string, unknown>> | undefined, def: Pick<WidgetDef, 'priv'> | undefined): boolean {
  const c = cfg?.veil;
  return typeof c === 'boolean' ? c : !!def?.priv;
}

/** The name of a placement without a name of its own: the kind name, with its number from the second one on (「メモ 2」). */
export function defaultNameOf(id: string): string {
  const n = instanceNo(id);
  return nameOf(id) + (n >= 2 ? ' ' + String(n) : '');
}

/** Prefix of every key the dashboard saves (`lgd.v1:global`, `lgd.v1:w:<配置ID>`). */
const KEY_PREFIX = 'lgd.v1:';

/** Result of reading a file or the clipboard (実装ガイド 5章). Nothing changes unless `ok`. */
export type ImportResult = { ok: true } | { ok: false; reason: string };
/** What a file would bring, shown in the confirmation before it replaces anything (`previewImport`). */
/** `partial`: the file was written while some large record could not be read (`exportAll`); the records it lacks are kept. */
/** `dests`: hosts of 取得先 (`dest` fields) the file set to something else than the default; they are not taken. */
export type ImportPreview = {
  ok: true; boards: number; placements: number; at: number | null; records: boolean; partial: boolean; dests: string[];
} | { ok: false; reason: string };
/**
 * A reading done by `importAll`: `left` = sections the store did not take (`saveAllNow`); `undo` puts back the sections and
 * the large records as they were before.
 */
export type ImportDone = { ok: true; left: string[]; undo: () => Promise<RestoreResult> } | { ok: false; reason: string };
/**
 * Putting back the state before a reading: `partial` = some large record could not be written back (the state kept before
 * the reading stays, so 「読み込む前に戻す」 can try again, review 2026-12-10 #36); `none` = nothing kept, or it cannot be read.
 */
export type RestoreResult = 'done' | 'partial' | 'none';
/** An export with its large records (`exportAll`); `missed`: some record could not be read and is not in it. */
export type ExportText = Readonly<{ text: string; missed: boolean }>;

/**
 * The product's upper bounds, one place for all (利用者の決定 2026-12-05 U8): adding a board or a placement stops here,
 * and a file over them is not read. So whatever can be made can be written out and read back (review 2026-12-05 #22:
 * 51 boards could be made but their export was refused). Far above what the screens can show, low enough that a crafted
 * file cannot freeze the page or fill the storage: localStorage holds about 5 MB in all. Data already over them (made by
 * an older build) is never cut down.
 * `chars` is for what goes to localStorage (settings and small records); `file` for a whole file with its large records
 * (IndexedDB, P3d), which may be far larger (images of 受け渡し, conversations).
 */
export const DATA_LIMITS = { chars: 5_000_000, file: 50_000_000, boards: 50, placements: 500 } as const;

/**
 * Result of saving the export file: `saved` = the user picked a place and the file was written
 * (`showSaveFilePicker`); `started` = a download was started (completion cannot be confirmed); `cancel`; `fail`.
 */
export type SaveResult = 'saved' | 'started' | 'cancel' | 'fail';
export type FileSaver = (json: string, filename: string) => SaveResult | Promise<SaveResult>;

/** User-facing reasons for a rejected import. */
export const IMPORT_REASONS: Readonly<Record<'format' | LockReason, string>> = {
  format: '読み込めるデータではありません',
  future: '新しい版で書き出したデータのため読み込めません',
  broken: 'データの一部が壊れているため読み込めません',
  migrate: '古い形式の記録を移せないため読み込めません',
};
/** A reading is refused when the large records it would replace cannot be read first (they could not be put back). */
export const IMPORT_RECORDS_UNREAD = '今の表・会話・スケッチなどを読めないため、読み込みをやめました';
/** When the state before a reading could not be kept (storage full): the reading goes on, 元に戻す still works until reload. */
export const BACKUP_FAILED = '保存できなかったため、読み込む前の状態を残せませんでした（このあとの「元に戻す」は使えます）';
/** After ファイルに保存 / 書き出し when some large record could not be read. */
export const EXPORT_MISSED = '一部の大きな記録（表・会話・スケッチなど）を読めなかったため、ファイルに入っていません';
export const IMPORT_LIMIT_REASON = '大きすぎるため読み込めません（画面' + String(DATA_LIMITS.boards) + '・ウィジェット' + String(DATA_LIMITS.placements) + '・設定と記録は約5MB・ファイル全体は約50MBまで）';

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** JSON with object keys sorted: the same content compares equal whatever order its keys were put in. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (isPlain(v)) return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  return JSON.stringify(v) ?? 'null';
}
const same = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);
/**
 * Three-way merge of a map (mine, the base both started from, theirs): every entry this tab did not change takes theirs
 * (added, changed or removed there); entries this tab changed stay as this tab has them.
 */
function merge3Map(m: Record<string, unknown>, b: Record<string, unknown>, o: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...m };
  for (const k of new Set([...Object.keys(b), ...Object.keys(o)])) {
    if (!same(m[k], b[k])) continue;
    if (k in o) out[k] = o[k];
    else delete out[k];
  }
  return out;
}
/** Three-way merge of a list of IDs (or of items with an `id`): additions and removals of both sides; this tab's order. */
function merge3List(m: readonly unknown[], b: readonly unknown[], o: readonly unknown[]): unknown[] {
  const id = (x: unknown): string => (isPlain(x) && typeof x.id === 'string' ? x.id : canonical(x));
  const inB = new Set(b.map(id)), inM = new Set(m.map(id)), inO = new Set(o.map(id));
  const gone = new Set([...inB].filter(k => !inO.has(k)));
  return [...m.filter(x => !gone.has(id(x))), ...o.filter(x => !inB.has(id(x)) && !inM.has(id(x)))];
}
const HIST_KEYS = ['off', 'place', 'groups', 'order', 'sizes', 'gs', 'pins', 'lockSz', 'pgW'] as const;
/** Kinds whose records are part of undo history (項目: habit, links). */
const HIST_DATA_KINDS: readonly string[] = ['habit', 'links'];

/**
 * Toasts shown at once: 3 ordinary ones, plus the newest `STAY_MAX` that stay until pressed. Older ones that stay are kept
 * (up to `STAY_KEEP`) and wait behind 「ほか N 件の知らせがあります」; one comes up when a shown one is stopped (review
 * 2026-12-05 #23: two days of alarms while away must not disappear unseen).
 */
const TOAST_MAX = 3;
export const STAY_MAX = 3;
const STAY_KEEP = 100;
function keepToasts(list: readonly Toast[]): Toast[] {
  const stay = list.filter(x => x.stay).slice(-STAY_KEEP);
  const rest = list.filter(x => !x.stay).slice(-TOAST_MAX);
  return list.filter(x => stay.includes(x) || rest.includes(x));
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** `records`: the file's large records, checked and cleaned; null when the file has none (written before P3d). */
type ImportPlan = {
  ok: true; g: GlobalSection; sections: Record<string, WidgetSection>; at: number | null; records: Map<string, unknown> | null;
  partial: boolean; dests: string[];
} | { ok: false; reason: string };

/** The host of a 取得先 for the confirmation (the text itself when it is not a URL). */
function hostOf(v: unknown): string {
  const t = String(v);
  try { return new URL(t).host || t; } catch { return t.slice(0, 60); }
}

/**
 * Drops the 取得先 (`dest` fields) a read file sets to something else than the default (review 2026-12-16 #45: a file
 * from someone else must not send the position or the IP address to their server without a word). Returns their hosts.
 */
function dropDests(id: string, sec: WidgetSection): string[] {
  const out: string[] = [];
  for (const f of defOf(id)?.f ?? []) {
    if (!f.dest || !(f.k in sec.cfg) || sec.cfg[f.k] === f.d) continue;
    out.push(hostOf(sec.cfg[f.k]));
    sec.cfg = Object.fromEntries(Object.entries(sec.cfg).filter(([k]) => k !== f.k));
  }
  return out;
}

/** Record keys of the state before the last reading (one generation, P3d). Not placement keys, so never exported. */
const BACKUP_KEY = '@before-import';
const BACKUP_AT_KEY = '@before-import:at';
/** What is kept: the snapshot (without the undo history), the large records of the placements read, and those IDs. */
type ImportBackup = { at: number; snap: SectionSnapshot; ids: string[]; records: Map<string, unknown> | null };
const isBackup = (v: unknown): v is ImportBackup => isObj(v) && typeof v.at === 'number' && Array.isArray(v.ids)
  && (v.records === null || v.records instanceof Map) && isObj(v.snap) && typeof v.snap.g === 'string'
  && typeof v.snap.cfg === 'string' && typeof v.snap.data === 'string' && v.snap.bytes instanceof Map
  && v.snap.pending instanceof Map && v.snap.locked instanceof Map && isObj(v.snap.saved) && Array.isArray(v.snap.hist);

export class Dashboard {
  readonly g: GlobalSection;
  readonly ui: UiState;
  readonly cfg: Record<string, WidgetCfg>;
  readonly data: Record<string, unknown>;
  readonly env: Env;
  readonly layout: ComputedRef<Layout>;
  readonly dark: ComputedRef<boolean>;
  /** All placement IDs in registry order, then by number (DOM order of the widgets). */
  readonly ids: ComputedRef<string[]>;
  readonly now: () => number;
  /** 非同期の記録の保存先 (大きな記録、`records.ts`). Null until the app passes one (used from P2). */
  readonly records: RecordStore | null;
  private readonly store: SectionStore;
  private readonly defs: Readonly<Record<string, WidgetDataDef<unknown>>>;
  private readonly recordKinds: Readonly<Record<string, RecordKind>>;
  private readonly later: (fn: () => void, ms: number) => unknown;
  private toastSeq = 0;
  private hist: string[] = [];
  private histSig = '';
  private histLast = 0;
  private undoing = false;
  /** The history was emptied by a change from another tab (the undo toast then says why nothing is undone). */
  private histLostToRemote = false;
  /** Per key: the serialization last read (load baseline) or written. A section is written only when it differs. */
  private saved: Record<string, string> = {};
  /** Writes that failed (quota…); retried on the next write. */
  private pending = new Map<string, string>();
  /** Large records changed by another tab, or replaced here by a reading (`stateSignature`). */
  private recordsSeen = 0;
  private saveFailing = false;
  /** `saveAllNow` is writing: its caller tells the user about a failure. */
  private quietSave = false;
  /** Keys never written this session (newer or broken sections); value = the parsed saved JSON, if any. */
  private locked = new Map<string, { reason: LockReason; raw: unknown }>();
  private toastHold = false;
  private readonly ready: ReadonlySet<string> | null;
  /** Called when the active screen changes; the shell scrolls the pager. */
  onGo: ((page: number, smooth: boolean) => void) | null = null;
  /** Saves the export file (set by `main.ts`; see `SaveResult`). */
  onExport: FileSaver | null = null;

  constructor(opts: DashOptions) {
    this.now = opts.now ?? (() => Date.now());
    this.store = opts.store;
    this.defs = opts.dataDefs;
    this.later = opts.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
    this.ready = opts.implemented ? new Set(opts.implemented) : null;
    this.records = opts.records ?? null;
    this.recordKinds = opts.recordKinds ?? {};
    const t = this.now();
    const gr = readGlobal(this.store, t);
    const global = gr.state === 'ok' ? gr.value : defaultGlobal(t);
    if (gr.state === 'locked') this.locked.set(GLOBAL_KEY, { reason: gr.reason, raw: gr.raw });
    const cfg: Record<string, WidgetCfg> = {};
    const data: Record<string, unknown> = {};
    for (const id of global.order) {
      const def = this.dataDefOf(id);
      const r = readWidget(this.store, id, def, t);
      if (r.state === 'locked') this.locked.set(widgetKey(id), { reason: r.reason, raw: r.raw });
      cfg[id] = r.state === 'ok' ? r.value.cfg : {};
      if (def) data[id] = r.state === 'ok' ? r.value.data : def.initial(t);
    }
    this.g = reactive(global);
    this.cfg = reactive(cfg);
    this.data = reactive(data);
    this.ui = reactive({ ...defaultUi(t), tour: global.tourDone ? -1 : 0 });
    this.env = reactive<Env>({ width: 1440, height: 900, fontScale: 1, sat: 0, sab: 0, prefersDark: false, finePointer: true });
    this.ids = computed(() => sortInstances(this.g.order));
    this.layout = computed(() => computeLayout(
      { width: this.env.width, height: this.env.height, fontScale: this.env.fontScale, sat: this.env.sat, sab: this.env.sab },
      { dens: this.g.gs.dens, groups: this.g.groups, place: this.g.place, order: this.g.order, off: this.g.off, pins: this.g.pins, sizes: this.g.sizes, pgW: this.g.pgW },
    ));
    this.dark = computed(() => this.g.gs.theme === 'dark' || (this.g.gs.theme === null && this.env.prefersDark));
    this.histSig = this.histSignature();
    // Baseline: what was loaded counts as saved, so only sections changed from now on are written.
    this.saved[GLOBAL_KEY] = this.serializeGlobal();
    for (const id of this.g.order) this.saved[widgetKey(id)] = this.serializeWidget(id);
    if (this.locked.size) this.toast('この版では読めない保存データがあります。上書きせずに残しています', 'warn');
    // Large records that could not be written count as a save problem too (P3d).
    if (this.records) this.records.onFailing = () => { this.syncSaveState(); };
    this.syncSaveState();
    // Whether a state before a reading is kept (P3d); another tab's reading changes it.
    const rs = this.records;
    if (rs) {
      const readAt = (): void => {
        rs.get(BACKUP_AT_KEY).then((v) => { this.ui.backupAt = typeof v === 'number' ? v : null; }, () => { /* reported */ });
      };
      readAt();
      rs.watch((k) => {
        if (k === BACKUP_AT_KEY) readAt();
        else if (!k.startsWith('@')) this.recordsSeen++;
      });
    }
  }
  /** `ui.saveLocked` / `ui.saveFailing` from the sections now (after every change of `locked` or `pending`). */
  private syncSaveState(): void {
    const failing = this.pending.size > 0 || (this.records?.failing() ?? 0) > 0, locked = this.locked.size;
    // A new problem shows the band again, even if it was put away.
    if ((failing && !this.ui.saveFailing) || locked > this.ui.saveLocked) this.ui.saveBandHidden = false;
    this.ui.saveLocked = locked;
    this.ui.saveFailing = failing;
  }
  /** 「しまう」 the save problem band (false), or show it again from the bottom bar's mark (true). */
  showSaveBand(show: boolean): void {
    this.ui.saveBandHidden = !show;
  }
  /** 「もう一度保存」: writes what is still pending. True when everything is saved now. */
  async retrySave(): Promise<boolean> {
    this.quietSave = true;
    try { this.flush(); } finally { this.quietSave = false; }
    // Large records whose write failed (P3d) are written again too.
    const recs = this.records ? await this.records.retry() : true;
    this.syncSaveState();
    return this.pending.size === 0 && recs;
  }

  /** Starts persistence/history watchers (one per section). Call once from the root component. */
  start(): () => void {
    const per = new Map<string, WatchStopHandle>();
    const watchSection = (id: string): void => {
      if (per.has(id)) return;
      // immediate: a placement added later (no baseline yet) gets its section written right away.
      // Only placements in the order are written (one dropped by undoing a reading keeps the bytes restored for it).
      per.set(id, watch(() => this.serializeWidget(id), v => { this.track(); if (this.g.order.includes(id)) this.write(widgetKey(id), v); }, { immediate: true }));
    };
    const offRemote = this.store.watch?.((key, value) => { this.applyRemote(key, value); }) ?? (() => {});
    const stops = [
      offRemote,
      // The history first: a write may take in another tab's global changes (`mergeGlobal`) and moves the history onto them.
      watch(() => this.serializeGlobal(), v => { this.track(); this.write(GLOBAL_KEY, v); }),
      watch(() => [...this.g.order], ids => { ids.forEach(watchSection); }, { immediate: true }),
    ];
    return () => { stops.forEach(s => { s(); }); per.forEach(s => { s(); }); per.clear(); };
  }

  // ---------- settings ----------
  /** Record definition of a placement (by its kind: `links#2` → links). */
  dataDefOf(id: string): WidgetDataDef<unknown> | undefined {
    return this.defs[kindOf(id)];
  }
  cfgOf(id: string, key: string): FieldValue | undefined {
    const c = this.cfg[id];
    const v = c?.[key];
    if (v !== undefined) return v;
    return REGISTRY[kindOf(id)] ? fieldDefault(kindOf(id), key) : undefined;
  }
  /**
   * Sets one setting of a placement after the same check used for restoring and importing (`checkField`).
   * Returns false (and changes nothing) for an invalid value or an unknown placement/setting.
   */
  setCfg(id: string, key: string, v: FieldValue): boolean {
    if (!isInstanceId(id)) return false;
    const ok = checkField(kindOf(id), key, v);
    if (ok === undefined) return false;
    this.cfg[id] = { ...(this.cfg[id] ?? {}), [key]: ok };
    return true;
  }
  /**
   * Like `setCfg`, but the change is not undone by 「元に戻す」: used after an irreversible confirmation (AIチャットの「会話を
   * 保存」をオフ deletes the saved conversation, which undo cannot bring back; review 2026-12-05 #29). Earlier history entries
   * get the new value too, so undoing an earlier change does not turn it back either.
   */
  setCfgFinal(id: string, key: string, v: FieldValue): boolean {
    if (!this.setCfg(id, key, v)) return false;
    const now = this.cfg[id]?.[key];
    this.hist = this.hist.map((sig) => {
      try {
        const o = JSON.parse(sig) as { cfg?: Record<string, Record<string, unknown>> };
        const cfg = o.cfg ?? {};
        o.cfg = { ...cfg, [id]: { ...(cfg[id] ?? {}), [key]: now } };
        return JSON.stringify(o);
      } catch {
        return sig;
      }
    });
    this.histSig = this.histSignature();
    return true;
  }
  setG<K extends keyof GlobalSettings>(key: K, v: GlobalSettings[K]): void {
    this.g.gs[key] = v;
  }
  /**
   * The name a placement is shown by (P3e): its own name if it has one, else the kind name, with the number from the second
   * one on (「メモ」, 「メモ 2」). The first placement of every kind keeps the name it always had.
   */
  nameOf(id: string): string {
    const own = this.cfg[id]?.[NAME_KEY];
    return typeof own === 'string' && own !== '' ? own : defaultNameOf(id);
  }
  /**
   * The placement whose record `id` uses (P3e): another placement of the same kind when its 「記録」 setting names one that
   * still exists and uses its own record, else `id` itself. One step only, so a record is always owned by a placement that
   * keeps it; a setting that no longer fits (the other placement is gone, or uses a third one's record) falls back to the
   * placement's own record, which is never removed by choosing another.
   */
  ownerOf(id: string): string {
    const src = this.srcOf(id);
    return src !== '' && this.srcOf(src) === '' ? src : id;
  }
  /** The other placement named by `id`'s 「記録」 setting, if it is one that exists ('' = none or not valid). */
  private srcOf(id: string): string {
    const v = this.cfg[id]?.[SRC_KEY];
    if (typeof v !== 'string' || v === '' || v === id || kindOf(v) !== kindOf(id) || !REGISTRY[kindOf(id)]?.share) return '';
    return this.g.order.includes(v) ? v : '';
  }
  /** Placements that use `id`'s record (P3e; their 「記録」 names it). */
  sharersOf(id: string): string[] {
    return this.g.order.filter(x => x !== id && this.ownerOf(x) === id);
  }
  /** A placement's record: the record of the placement it uses (`ownerOf`, P3e), its own by default. */
  dataOf<T>(id: string): T {
    return this.data[this.ownerOf(id)] as T;
  }
  setData<T>(id: string, v: T): void {
    this.data[this.ownerOf(id)] = v;
  }
  /**
   * Writes a placement's section now instead of on the next tick, and says whether the store took it, so a widget that
   * reports 「保存しました」 can say it only after the write (レビュー 2026-12-04 #27). The shared 「容量がいっぱい」 toast is
   * left to the caller, which says what happened to its own change. A refused section stays pending and is retried on the
   * next write, as any other.
   */
  saveNow(id: string): boolean {
    const key = widgetKey(id);
    if (!this.g.order.includes(id) || this.locked.has(key)) return false;
    this.saveFailing = true; // the flush below does not toast; it sets the flag back from what it wrote
    this.write(key, this.serializeWidget(id));
    if (!this.pending.size) this.saveFailing = false;
    return !this.pending.has(key);
  }
  accent(): readonly [string, string, string] {
    return ACCENTS[this.g.gs.acc] ?? ACCENTS[0] ?? ['#2f6f9f', '#82b8de', 'ブルー'];
  }
  /** CSS custom properties derived from global settings (実装ガイド 3章「利用者設定から決まる値」). */
  rootVars(): Record<string, string> {
    const v = this.g.gs.glass / 100;
    const a = this.accent();
    const la = 0.78 - 0.48 * v, da = 0.09 - 0.06 * v;
    const blur = (6 + 26 * v).toFixed(1);
    return {
      '--a1': 'light-dark(' + a[0] + ', ' + a[1] + ')',
      '--glass': 'light-dark(rgba(255,255,255,' + la.toFixed(3) + '), rgba(255,255,255,' + da.toFixed(3) + '))',
      // 脇役（検索・クイックリンク）の沈めたガラス（P5b、overrides.css）。「ガラスの透明感」に比例し、既定の 60 で .30 / .04.
      '--glass-lo': 'light-dark(rgba(255,255,255,' + (la * 0.61).toFixed(3) + '), rgba(255,255,255,' + (da * 0.74).toFixed(3) + '))',
      '--blur': blur + 'px',
      '--bf': v > 0 ? 'blur(' + blur + 'px) saturate(180%)' : 'none',
      '--rad': String(this.g.gs.rad) + 'px',
      '--sat': String(this.env.sat) + 'px',
      '--sab': String(this.env.sab) + 'px',
    };
  }

  // ---------- widgets ----------
  isOn(id: string): boolean {
    return !this.g.off[id];
  }
  pgOn(id: string): boolean {
    return isFullScreen(this.g, id);
  }
  sizeOf(id: string): Size {
    return sizeOf(this.g, id);
  }
  /** 「人前では隠す」 setting of a placement (see `veilSetting`). */
  veilOf(id: string): boolean {
    return veilSetting(this.cfg[id], defOf(id));
  }
  /**
   * Hidden now (仕様書 3章「人前では隠す」): 「中身を隠す」 is on, the placement hides in public and was not shown with
   * 「表示する」. Takes precedence everywhere: board, front view, temporary use, full screen, state overlay, 1×1 notices.
   */
  veiled(id: string): boolean {
    return this.g.gs.veil && !this.ui.peek[id] && this.veilsRecord(id);
  }
  /**
   * The placement hides in public, or shows a record whose owner does (P3e: a placement that uses another one's record must
   * not show what the owner hides; レビュー 2026-12-13 #41).
   */
  veilsRecord(id: string): boolean {
    return this.veilOf(id) || this.sourcesOf(id).some(s => this.veilOf(s));
  }
  /**
   * The other placements whose content `id` shows: the owner of its record (P3e) and the placement named by a `pick` setting
   * in effect (P4a: グラフの「表」, レビュー 2026-12-15 #44: a chart must not show what the table hides).
   */
  sourcesOf(id: string): string[] {
    const out: string[] = [];
    const owner = this.ownerOf(id);
    if (owner !== id) out.push(owner);
    for (const f of defOf(id)?.f ?? []) {
      if (!f.pick || (f.on && !f.on[1].includes(String(this.cfgOf(id, f.on[0]))))) continue;
      const s = this.pickedOf(id, f.k);
      if (s && s !== id && !out.includes(s)) out.push(s);
    }
    return out;
  }
  /** The placement a `pick` setting names: its value when that is a placement of the kind, else the first one (null: none). */
  pickedOf(id: string, key: string): string | null {
    const kind = defOf(id)?.f.find(f => f.k === key)?.pick;
    if (!kind) return null;
    const all = this.g.order.filter(x => kindOf(x) === kind && defOf(x));
    const v = this.cfgOf(id, key);
    return typeof v === 'string' && all.includes(v) ? v : all[0] ?? null;
  }
  /** The toasts on screen, and how many notices that stay wait behind them (「ほか N 件」). */
  shownToasts(): { list: Toast[]; more: number } {
    const stays = this.ui.toasts.filter(t => t.stay && !t.out);
    const wait = new Set(stays.slice(0, Math.max(0, stays.length - STAY_MAX)));
    return { list: this.ui.toasts.filter(t => !wait.has(t)), more: wait.size };
  }
  /** The text a toast shows now: a notice of a placement hidden in public shows its hidden-content text (U10). */
  toastText(t: Toast): string {
    return t.of !== undefined && t.veil !== undefined && this.veiled(t.of) ? t.veil : t.text;
  }
  /** The kind has an implementation (see `DashOptions.implemented`); other kinds show 「準備中」 (review #9). */
  isReady(kind: string): boolean {
    return this.ready ? this.ready.has(kind) : kind in REGISTRY;
  }
  /** `.w` class modifiers (prototype `k[id]`). */
  frameClass(id: string): string {
    const u = this.ui;
    const tmp = u.temp === id && u.big === id;
    const hidden = (this.g.off[id] || this.pgOn(id)) && !tmp;
    const big = u.big === id && (tmp || !this.g.off[id]);
    const veil = this.veiled(id);
    return [hidden ? 'off' : '', big ? 'big' : '', tmp ? 'tmp' : '', veil ? 'veil' : ''].filter(Boolean).join(' ');
  }
  boardName(gi: number): string {
    return this.g.groups[gi]?.n ?? '';
  }
  /** Screen label: 「ボード 1」, 「ボード 1の2」/「ボード 1-2」 for boards spanning screens, or the kind name of a full-screen view. */
  screenLabel(i: number, sep: 'の' | '-'): string {
    const L = this.layout.value;
    const full = L.full[i];
    if (full) return this.nameOf(full);
    const gi = Math.max(0, L.phys[i] ?? 0);
    const f = L.first[gi] ?? 0;
    const many = L.phys.filter(x => x === gi).length > 1;
    const n = this.boardName(gi);
    return many ? n + sep + String(i - f + 1) : n;
  }

  // ---------- screens ----------
  get pageCount(): number {
    return this.layout.value.total;
  }
  get page(): number {
    return Math.min(this.ui.page, this.pageCount - 1);
  }
  go(i: number, smooth = true): void {
    const p = Math.max(0, Math.min(this.pageCount - 1, i));
    this.ui.page = p;
    this.onGo?.(p, smooth);
  }
  next(): void { this.go(this.page + 1); }
  prev(): void { this.go(this.page - 1); }
  homeIndex(): number {
    const gi = this.g.groups.findIndex(g => g.id === this.g.gs.home);
    return gi > 0 ? this.layout.value.first[gi] ?? 0 : 0;
  }
  goHome(): void { this.go(this.homeIndex()); }

  // ---------- panels / layers (仕様書 7章) ----------
  openPanel(p: Panel, extra: Partial<UiState> = {}): void {
    Object.assign(this.ui, { panel: p, ...extra });
  }
  /** × : back to where the sheet was opened from (board or edit mode). */
  closePanel(): void {
    Object.assign(this.ui, { panel: 'none', sel: null, ret: null });
  }
  /** 「戻る」: closes the top layer only (仕様書 7章「重なりと戻り先」, `back.ts`). */
  back(): void {
    const r = backStep(this.ui);
    if (!r) return;
    if (r.layer === 'menu') { Object.assign(this.ui, { mn: null, mnQ: '', mnAt: null }); return; }
    // A dialog closes as キャンセル; the tour as スキップ.
    if (r.layer === 'dialog') { this.dialogCancel(); return; }
    if (r.layer === 'tour') this.g.tourDone = true;
    Object.assign(this.ui, r.next);
  }
  toggleEdit(): void {
    const on = !this.ui.edit;
    Object.assign(this.ui, { edit: on, sel: null, panel: 'none', mn: null });
  }
  /** Open a widget: move to it if placed, else use it without placing (一時利用). */
  openWidget(id: string): void {
    const pos = this.layout.value.pos[id];
    if (!this.g.off[id] && pos) { Object.assign(this.ui, { panel: 'none', flash: id }); this.go(pos.page); }
    else Object.assign(this.ui, { big: id, temp: id, panel: 'none', ret: null, sel: null });
  }

  // ---------- toasts (仕様書 5章) ----------
  /**
   * Shows a toast. At most 3 at a time, the oldest going first; a `stay` toast (with its action, e.g. 「止める」) stays until
   * the action is pressed and is not pushed out (the newest `STAY_MAX` of them are shown, see `shownToasts`; review
   * 2026-12-04 #23, 2026-12-05 #23).
   */
  toast(text: string, kind: ToastKind = 'info', act: ToastAct | null = null, opts: { stay?: boolean; of?: string; veil?: string } = {}): number {
    const id = ++this.toastSeq;
    const t: Toast = {
      id, text, kind, act, ...(opts.stay ? { stay: true } : {}),
      ...(opts.of !== undefined && opts.veil !== undefined ? { of: opts.of, veil: opts.veil } : {}),
    };
    this.ui.toasts = keepToasts([...this.ui.toasts, t]);
    if (opts.stay) return id;
    const fade = (): void => {
      if (this.toastHold) { this.later(fade, 800); return; }
      this.ui.toasts = this.ui.toasts.map(x => (x.id === id ? { ...x, out: true } : x));
      this.later(() => { this.dropToast(id); }, 220);
    };
    const secs = Number(this.cfgOf('toast', 'dur')) || 3;
    this.later(fade, act ? 10000 : secs * 1000);
    return id;
  }
  /** Progress toast replaced by a completion toast in place. */
  busy(text: string, ms: number, doneText: string): void {
    const id = ++this.toastSeq;
    this.ui.toasts = keepToasts([...this.ui.toasts, { id, text, kind: 'info' as const, act: null, spin: true } satisfies Toast]);
    this.later(() => { this.dropToast(id); this.toast(doneText, 'ok'); }, ms);
  }
  dropToast(id: number): void {
    this.ui.toasts = this.ui.toasts.filter(x => x.id !== id);
  }
  holdToasts(on: boolean): void { this.toastHold = on; }

  // ---------- dialog ----------
  confirm(spec: DialogSpec): void { this.ui.dlg = spec; }
  dialogOk(): void {
    const d = this.ui.dlg;
    this.ui.dlg = null;
    d?.onOk?.();
  }
  dialogAlt(): void {
    const d = this.ui.dlg;
    this.ui.dlg = null;
    d?.alt?.fn();
  }
  dialogCancel(): void {
    const d = this.ui.dlg;
    this.ui.dlg = null;
    if (d?.onCancel) d.onCancel();
    else if (d?.two) this.toast('キャンセルしました', 'info');
  }

  // ---------- undo (仕様書 7章「元に戻すの履歴」) ----------
  get canUndo(): boolean { return this.hist.length > 0; }
  /** Snapshot-based undo with a toast action; used by destructive layout changes. */
  undoable(text: string): void {
    this.toast(text, 'info', { label: '元に戻す', fn: () => { this.undo(); } });
  }
  undo(): void {
    const prev = this.hist.pop();
    if (prev === undefined) { this.toast(this.histLostToRemote ? '別のタブで同じところが変わったため、戻せません' : '戻せる変更はありません', 'info'); return; }
    this.histLast = 0;
    if (prev === this.histSig) return;
    this.undoing = true;
    this.restoreSignature(prev);
    this.toast('元に戻しました', 'info');
  }
  private histSignature(): string {
    const o: Record<string, unknown> = {};
    for (const k of HIST_KEYS) o[k] = this.g[k];
    o.cfg = this.cfg;
    for (const id of this.g.order) if (HIST_DATA_KINDS.includes(kindOf(id))) o['d:' + id] = this.data[id];
    return JSON.stringify(o);
  }
  private restoreSignature(sig: string): void {
    const o = JSON.parse(sig) as Record<string, unknown>;
    const g = sanitizeGlobal({ ...this.g, ...o }, this.now());
    for (const k of HIST_KEYS) (this.g as Record<string, unknown>)[k] = g[k];
    const cfg = (o.cfg ?? {}) as Record<string, unknown>;
    for (const id of this.g.order) this.cfg[id] = sanitizeCfg(id, cfg[id]);
    for (const id of this.g.order) {
      const def = this.dataDefOf(id);
      const raw = o['d:' + id];
      if (def && raw !== undefined) this.data[id] = def.sanitize(raw, this.now()) ?? def.initial(this.now());
    }
  }
  private track(): void {
    const sig = this.histSignature();
    if (sig === this.histSig) return;
    if (this.undoing) { this.undoing = false; this.histSig = sig; return; }
    const t = this.now();
    if (!(this.histLast && t - this.histLast < 700)) {
      this.histLostToRemote = false;
      this.hist.push(this.histSig);
      if (this.hist.length > 40) this.hist.shift();
    }
    this.histLast = t;
    this.histSig = sig;
  }
  /**
   * Another tab changed some of what the history holds (`before` → `after`, parsed signatures). Every entry takes the
   * new values of exactly those parts (per setting of `gs` and per placement of `cfg`), so undo never puts back the
   * other tab's change but still undoes this tab's own changes elsewhere. Entries left with nothing to undo are dropped
   * (review 2026-12-04 #33).
   */
  private rebaseHistory(before: Record<string, unknown>, after: Record<string, unknown>): void {
    const had = this.hist.length;
    const moves: ((o: Record<string, unknown>) => void)[] = [];
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const b = before[k], a = after[k];
      if (same(b, a)) continue;
      if (isPlain(b) && isPlain(a)) {
        for (const sub of new Set([...Object.keys(b), ...Object.keys(a)])) {
          if (same(b[sub], a[sub])) continue;
          moves.push((o) => { const inner = isPlain(o[k]) ? { ...o[k] } : {}; inner[sub] = a[sub]; o[k] = inner; });
        }
      } else moves.push((o) => { o[k] = a; });
    }
    if (!moves.length) { this.histSig = this.histSignature(); return; }
    const kept: string[] = [];
    let next = canonical(after);
    for (let i = this.hist.length - 1; i >= 0; i--) {
      const o = JSON.parse(this.hist[i] ?? '{}') as Record<string, unknown>;
      for (const m of moves) m(o);
      // A placement added by the other tab keeps its settings and records when an older state is put back.
      if (isPlain(o.cfg) && isPlain(after.cfg)) for (const id of Object.keys(after.cfg)) if (!(id in o.cfg)) o.cfg[id] = after.cfg[id];
      for (const key of Object.keys(after)) if (key.startsWith('d:') && !(key in o)) o[key] = after[key];
      const c = canonical(o);
      if (c === next) continue;
      kept.unshift(JSON.stringify(o));
      next = c;
    }
    this.hist = kept;
    this.histSig = this.histSignature();
    if (had && !kept.length) this.histLostToRemote = true;
  }

  // ---------- placement ----------
  /** Remove from board (未配置). */
  unplace(id: string): void {
    // A widget taken off while shown large (メモは狭い画面で書くと大きく表示) must not come back large when placed again.
    if (this.ui.big === id) Object.assign(this.ui, { big: null, temp: null, ret: null });
    this.g.off = { ...this.g.off, [id]: true };
    const pins = { ...this.g.pins };
    delete pins[id];
    this.g.pins = pins;
    this.undoable(this.nameOf(id) + ' をボードから外しました');
  }
  place(id: string, groupId: string): void {
    const off = { ...this.g.off };
    delete off[id];
    this.g.off = off;
    this.g.place = { ...this.g.place, [id]: groupId };
  }
  setSize(id: string, s: Size): void { this.g.sizes = { ...this.g.sizes, [id]: s }; }
  setPin(id: string, p: Pin | null): void {
    const pins = { ...this.g.pins };
    if (p) pins[id] = p; else delete pins[id];
    this.g.pins = pins;
  }
  /**
   * Creates another placement of `kind` (`links#2`) on board `gid` (default: the first board) and returns its ID.
   * Refused (null) for unknown kinds, for kinds with `multi: false`, whose only placement is the kind ID itself, and at
   * `DATA_LIMITS.placements`.
   * Its record is its own (利用者の決定 2026-12-09: 既定は独立); using another placement's record is a setting (`ownerOf`).
   */
  addInstance(kind: string, gid?: string): string | null {
    const def = REGISTRY[kind];
    if (!def?.multi) return null;
    // The same upper bound as reading a file (U8).
    if (this.g.order.length >= DATA_LIMITS.placements) return null;
    const taken = [...this.g.order];
    try { for (const k of this.store.keys()) if (k.startsWith(WIDGET_KEY_PREFIX)) taken.push(k.slice(WIDGET_KEY_PREFIX.length)); } catch { /* ignore */ }
    const id = nextInstanceId(kind, taken);
    const board = gid !== undefined && this.g.groups.some(g => g.id === gid) ? gid : this.g.groups[0]?.id ?? 'g0';
    const dd = this.dataDefOf(id);
    this.cfg[id] = {};
    if (dd) this.data[id] = dd.initial(this.now());
    this.g.order = [...this.g.order, id];
    this.g.place = { ...this.g.place, [id]: board };
    return id;
  }
  /**
   * Adds a board, up to `DATA_LIMITS.boards` (利用者の決定 2026-12-05 U8: what can be made can always be read back from
   * an export). At the limit nothing is added, the reason is shown, and null is returned. Boards already over the limit
   * (an older build) are kept as they are.
   */
  addBoard(): string | null {
    if (this.g.groups.length >= DATA_LIMITS.boards) {
      this.toast('画面は' + String(DATA_LIMITS.boards) + '枚までです。これ以上追加できません', 'warn');
      return null;
    }
    const id = 'g' + String(this.now().toString(36));
    this.g.groups = renumber([...this.g.groups, { id, n: '' }]);
    return id;
  }

  // ---------- persistence ----------
  private serializeGlobal(): string {
    return JSON.stringify({ v: GLOBAL_VERSION, ...this.g });
  }
  private serializeWidget(id: string): string {
    const def = this.dataDefOf(id);
    const d = this.data[id];
    const saved = def?.toSaved ? def.toSaved(d, k => this.cfgOf(id, k)) : d;
    return JSON.stringify(def ? { v: SECTION_VERSION, dv: def.version, cfg: this.cfg[id] ?? {}, data: saved } : { v: SECTION_VERSION, cfg: this.cfg[id] ?? {} });
  }
  /**
   * Another tab wrote `key` (P3a, 実装ガイド 7.3). The section is read with the same checks as at start and applied; what
   * it says counts as saved, so nothing is written back (a write of this tab still waiting for space is dropped: the
   * other tab's is newer). A placement the other tab added gets its section read too. A removed section is left to the
   * global section (the order says what exists). The shared undo history moves onto the other tab's change
   * (`rebaseHistory`): undo never puts it back, and this tab's own changes elsewhere can still be undone.
   *
   * Events can arrive late and out of order (a newer write by this tab or another may already be saved), so the event's
   * value is only the cue: what is in the store now is what is applied (review 2026-12-04 #33). A late event whose value
   * was already replaced never puts the older text back.
   */
  applyRemote(key: string, event: string | null): void {
    try { this.applyRemoteKey(key, event); } finally { this.syncSaveState(); }
  }
  private applyRemoteKey(key: string, event: string | null): void {
    if (!key.startsWith(KEY_PREFIX)) return;
    let value: string | null;
    try { value = this.store.get(key); } catch { value = event; }
    if (value === null || this.saved[key] === value) return;
    const t = this.now();
    const before = JSON.parse(this.histSignature()) as Record<string, unknown>;
    let raw: unknown;
    try { raw = JSON.parse(value); } catch { raw = undefined; }
    this.pending.delete(key);
    if (key === GLOBAL_KEY) {
      const p = raw === undefined ? { ok: false as const, reason: 'broken' as const } : parseGlobalSection(raw, t);
      if (!p.ok) { this.locked.set(key, { reason: p.reason, raw }); this.saved[key] = value; return; }
      this.locked.delete(key);
      for (const id of p.value.order) if (!(id in this.cfg)) this.loadSection(id, t);
      Object.assign(this.g, p.value);
      this.saved[key] = this.serializeGlobal();
    } else if (key.startsWith(WIDGET_KEY_PREFIX)) {
      const id = key.slice(WIDGET_KEY_PREFIX.length);
      if (!this.g.order.includes(id)) return;
      const p = raw === undefined ? { ok: false as const, reason: 'broken' as const } : parseWidgetSection(id, raw, this.dataDefOf(id), t);
      if (!p.ok) { this.locked.set(key, { reason: p.reason, raw }); this.saved[key] = value; return; }
      this.locked.delete(key);
      this.cfg[id] = p.value.cfg;
      if (this.dataDefOf(id)) this.data[id] = p.value.data;
      this.saved[key] = this.serializeWidget(id);
    } else return;
    this.rebaseHistory(before, JSON.parse(this.histSignature()) as Record<string, unknown>);
  }
  /**
   * Before writing the global section: if another tab wrote it since this tab last read or wrote it (its event not
   * handled yet), take in the parts this tab did not change so that neither tab's change is lost to the other's
   * whole-section write (review 2026-12-04 #33). Maps are merged per entry (each setting of `gs`, each placement of `off`,
   * `place`, `sizes`, `pins`…), the order and the boards by what each side added or removed (review 2026-12-05 #33).
   * Returns what to write.
   */
  private mergeGlobal(mine: string): string {
    let cur: string | null;
    try { cur = this.store.get(GLOBAL_KEY); } catch { return mine; }
    const base = this.saved[GLOBAL_KEY];
    if (cur === null || base === undefined || cur === base || cur === mine) return mine;
    let theirsRaw: unknown, baseRaw: unknown;
    try { theirsRaw = JSON.parse(cur); baseRaw = JSON.parse(base); } catch { return mine; }
    const t = this.now();
    const p = parseGlobalSection(theirsRaw, t);
    if (!p.ok || !isPlain(baseRaw)) return mine;
    // The saved text can differ from this tab's baseline in form only (written by an older build, keys in another order).
    if (same({ v: GLOBAL_VERSION, ...p.value }, baseRaw)) return mine;
    const theirs = p.value as unknown as Record<string, unknown>;
    const g = this.g as unknown as Record<string, unknown>;
    const merged: Record<string, unknown> = {};
    for (const k of Object.keys(theirs)) {
      const m = g[k], b = baseRaw[k], o = theirs[k];
      if (same(m, b)) merged[k] = o;
      // Per entry: settings (gs), and per placement (off, place, sizes, pins, lockSz, pgW…). Review 2026-12-05 #33.
      else if (isPlain(m) && isPlain(b) && isPlain(o)) merged[k] = merge3Map(m, b, o);
      // The order and the boards: what each side added or removed.
      else if ((k === 'order' || k === 'groups') && Array.isArray(m) && Array.isArray(b) && Array.isArray(o)) merged[k] = merge3List(m, b, o);
      else merged[k] = m;
    }
    const q = parseGlobalSection({ v: GLOBAL_VERSION, ...merged }, t);
    if (!q.ok) return mine;
    const before = JSON.parse(this.histSignature()) as Record<string, unknown>;
    for (const id of q.value.order) if (!(id in this.cfg)) this.loadSection(id, t);
    Object.assign(this.g, q.value);
    this.rebaseHistory(before, JSON.parse(this.histSignature()) as Record<string, unknown>);
    return this.serializeGlobal();
  }
  /** Reads one placement's section from the store into memory and takes it as saved. */
  private loadSection(id: string, t: number): void {
    const def = this.dataDefOf(id);
    const r = readWidget(this.store, id, def, t);
    if (r.state === 'locked') this.locked.set(widgetKey(id), { reason: r.reason, raw: r.raw });
    this.cfg[id] = r.state === 'ok' ? r.value.cfg : {};
    if (def) this.data[id] = r.state === 'ok' ? r.value.data : def.initial(t);
    this.saved[widgetKey(id)] = this.serializeWidget(id);
  }
  /**
   * Characters kept in the settings store (localStorage): every key and value of this origin, since they share one limit
   * (about 5MB). For the meter's 「設定の保存先」 (利用者の決定 2026-12-04 U7). NaN when the store cannot be read.
   */
  savedChars(): number {
    try {
      let n = 0;
      for (const k of this.store.keys()) n += k.length + (this.store.get(k)?.length ?? 0);
      return n;
    } catch {
      return NaN;
    }
  }
  /** Keys kept read-only this session (newer or broken sections). */
  lockedKeys(): string[] {
    return [...this.locked.keys()];
  }
  private write(key: string, value: string): void {
    if (this.locked.has(key)) return;
    if (this.saved[key] === value) this.pending.delete(key);
    else this.pending.set(key, value);
    if (this.pending.size) this.flush();
  }
  /**
   * Writes every section now (not waiting for the watchers) and returns the keys the store did not take (full). The
   * caller tells the user (no 「容量がいっぱい」 toast of its own here). Used after reading a file, so that 「読み込みました」
   * is said only when everything read is saved (review 2026-12-05 #22).
   */
  saveAllNow(): string[] {
    this.quietSave = true;
    try {
      this.write(GLOBAL_KEY, this.serializeGlobal());
      for (const id of this.g.order) this.write(widgetKey(id), this.serializeWidget(id));
    } finally {
      this.quietSave = false;
    }
    // Still failing: the next failed write does not toast again (the caller has told the user).
    this.saveFailing = this.pending.size > 0;
    this.syncSaveState();
    return [...this.pending.keys()];
  }
  /** Writes every pending section; a failed one stays pending and is retried on the next write. */
  private flush(): void {
    let failed = false;
    for (const [key, queued] of [...this.pending]) {
      try {
        const value = key === GLOBAL_KEY ? this.mergeGlobal(queued) : queued;
        if (value !== queued) this.pending.set(key, value);
        this.store.set(key, value);
        this.saved[key] = value;
        this.pending.delete(key);
      } catch {
        failed = true;
      }
    }
    if (failed && !this.saveFailing && !this.quietSave) {
      this.toast('容量がいっぱいで保存できません', 'warn', { label: 'ファイルに保存', fn: () => { void this.exportFile(); } });
    }
    this.saveFailing = failed;
    this.syncSaveState();
  }
  /** Whole export (実装ガイド 5章). Credentials/keys are never included. Locked sections are exported as saved. */
  exportJson(): string {
    return JSON.stringify(this.exportObj());
  }
  private exportObj(): Record<string, unknown> {
    const widgets: Record<string, unknown> = {};
    for (const id of this.g.order) {
      const lk = this.locked.get(widgetKey(id));
      if (lk) { if (lk.raw !== undefined) widgets[id] = lk.raw; continue; }
      widgets[id] = JSON.parse(this.serializeWidget(id)) as unknown;
    }
    const lg = this.locked.get(GLOBAL_KEY);
    const global = lg?.raw !== undefined ? lg.raw : JSON.parse(this.serializeGlobal()) as unknown;
    // `at`: when it was written (shown in the confirmation before reading it back; older files have none).
    return { format: EXPORT_FORMAT, v: EXPORT_VERSION, at: this.now(), global, widgets };
  }
  /** The record key's placement and kind entry, when it is a large record this build knows. */
  private recordOf(key: string): { id: string; rk: RecordKind } | null {
    const at = key.indexOf(':');
    if (at < 1) return null;
    const id = key.slice(0, at), rk = this.recordKinds[key.slice(at + 1)];
    return rk && isInstanceId(id) && kindOf(id) === rk.kind ? { id, rk } : null;
  }
  /** Keys of the large records of `ids` this build knows. */
  private async recordKeysOf(rs: RecordStore, ids: ReadonlySet<string>): Promise<string[]> {
    return (await rs.keys('')).filter((k) => { const r = this.recordOf(k); return !!r && ids.has(r.id); });
  }
  private async readRecords(rs: RecordStore, ids: ReadonlySet<string>): Promise<Map<string, unknown>> {
    const out = new Map<string, unknown>();
    for (const k of await this.recordKeysOf(rs, ids)) {
      const v = await rs.get(k);
      if (v !== undefined) out.set(k, v);
    }
    return out;
  }
  /**
   * Makes the large records of `ids` what `want` has (others of them removed, unless `keepOthers`), then tells the open
   * widgets. Returns the keys that could not be written or removed (review 2026-12-10 #36: the caller says so and keeps
   * what is needed to try again). When the keys cannot be listed, the others are not removed, and `'*'` among the returned keys says so.
   */
  private async putRecords(rs: RecordStore, ids: ReadonlySet<string>, want: ReadonlyMap<string, unknown>, keepOthers = false): Promise<string[]> {
    let now: string[] = [];
    let listed = true;
    if (!keepOthers) {
      try { now = await this.recordKeysOf(rs, ids); } catch { listed = false; }
    }
    const gone = now.filter(k => !want.has(k));
    const ops = [...gone.map(k => ({ k, p: rs.delete(k) })), ...[...want].map(([k, v]) => ({ k, p: rs.set(k, v) }))];
    const res = await Promise.allSettled(ops.map(o => o.p));
    rs.changed([...new Set([...gone, ...want.keys()])]);
    const failed = ops.filter((_, i) => res[i]?.status === 'rejected').map(o => o.k);
    return listed ? failed : [...failed, '*'];
  }
  /**
   * The whole export with the large records of the placements (P3d): records of kinds this build knows, as stored (also
   * one this build cannot read, like locked sections). A record not written yet (its write failed) is in it as this tab
   * has it. `missed` when some could not be read.
   */
  async exportAll(): Promise<ExportText> {
    const o = this.exportObj();
    const rs = this.records;
    if (!rs) return { text: JSON.stringify(o), missed: false };
    const records: Record<string, unknown> = {};
    let missed = false;
    let keys: string[] = [];
    try { keys = await this.recordKeysOf(rs, new Set(this.g.order)); } catch { missed = true; }
    for (const k of keys) {
      try { const v = await rs.get(k); if (v !== undefined) records[k] = v; } catch { missed = true; }
    }
    // A file that lacks some record says so: reading it keeps the records it lacks instead of removing them (review
    // 2026-12-10 #36, also when the file is read much later).
    return { text: JSON.stringify({ ...o, records, ...(missed ? { partial: true } : {}) }), missed };
  }
  /**
   * Checks the whole file first (envelope `format`/`v`, the global section's `v`, every widget section's `v`/`dv` and
   * records); nothing is applied unless everything is usable. Within supported versions unknown items are dropped and
   * missing ones fall back to defaults; sections of kinds this build does not know are skipped.
   */
  private planImport(raw: string): ImportPlan {
    const fail = (r: keyof typeof IMPORT_REASONS): ImportPlan => ({ ok: false, reason: IMPORT_REASONS[r] });
    if (raw.length > DATA_LIMITS.file) return { ok: false, reason: IMPORT_LIMIT_REASON };
    // A byte order mark (Windows のメモ帳 adds one when saving as UTF-8) is not part of the data (review 2026-12-05 #22).
    const text = raw.startsWith('\ufeff') ? raw.slice(1) : raw;
    let o: unknown;
    try { o = JSON.parse(text); } catch { return fail('format'); }
    const env = envelopeHeader.safeParse(o);
    if (!env.success) {
      const newer = isObj(o) && o.format === EXPORT_FORMAT && typeof o.v === 'number' && o.v > EXPORT_VERSION;
      return fail(newer ? 'future' : 'format');
    }
    if (env.data.v > EXPORT_VERSION) return fail('future');
    if (Object.keys(env.data.widgets).length > DATA_LIMITS.placements) return { ok: false, reason: IMPORT_LIMIT_REASON };
    // What goes to localStorage stays within its limit; the large records may take the file beyond it (P3d).
    if (raw.length > DATA_LIMITS.chars && JSON.stringify([env.data.global, env.data.widgets]).length > DATA_LIMITS.chars) {
      return { ok: false, reason: IMPORT_LIMIT_REASON };
    }
    const t = this.now();
    const g = parseGlobalSection(env.data.global, t);
    if (!g.ok) return fail(g.reason);
    if (g.value.groups.length > DATA_LIMITS.boards || g.value.order.length > DATA_LIMITS.placements) return { ok: false, reason: IMPORT_LIMIT_REASON };
    const sections: Record<string, WidgetSection> = {};
    const dests = new Set<string>();
    for (const [id, raw] of Object.entries(env.data.widgets)) {
      if (!isInstanceId(id)) continue;
      const p = parseWidgetSection(id, raw, this.dataDefOf(id), t);
      if (!p.ok) return fail(p.reason);
      sections[id] = p.value;
      for (const h of dropDests(id, p.value)) dests.add(h);
    }
    // Large records (P3d): those of the file's placements whose kind this build knows; one that cannot be read refuses the
    // file, like a section. Others (unknown kinds, other placements) are skipped.
    let records: Map<string, unknown> | null = null;
    if (env.data.records) {
      records = new Map();
      const ids = new Set([...g.value.order, ...Object.keys(sections)]);
      for (const [key, rv] of Object.entries(env.data.records)) {
        const r = this.recordOf(key);
        if (!r || !ids.has(r.id)) continue;
        const v = r.rk.clean(rv);
        if (v === undefined) return fail('broken');
        records.set(key, v);
      }
    }
    const at = typeof env.data.at === 'number' && Number.isFinite(env.data.at) && env.data.at > 0 ? env.data.at : null;
    return { ok: true, g: g.value, sections, at, records, partial: env.data.partial === true, dests: [...dests] };
  }
  /** Checks a file without changing anything, and says what it would bring (boards, placements, when it was written). */
  previewImport(text: string): ImportPreview {
    const plan = this.planImport(text);
    if (!plan.ok) return plan;
    const placements = new Set([...plan.g.order, ...Object.keys(plan.sections)]).size;
    return { ok: true, boards: plan.g.groups.length, placements, at: plan.at, records: plan.records !== null, partial: plan.partial, dests: plan.dests };
  }
  /** Validates the whole file, then applies it (see `planImport`). Returns why it was refused. */
  importJson(text: string): ImportResult {
    const plan = this.planImport(text);
    if (!plan.ok) return plan;
    this.applyPlan(plan);
    return { ok: true };
  }
  private applyPlan(plan: ImportPlan & { ok: true }): void {
    const t = this.now();
    const g = plan.g;
    // Records of placements missing from the imported order are kept (unplaced) instead of being dropped.
    const extra = Object.keys(plan.sections).filter(id => !g.order.includes(id));
    if (extra.length) {
      g.order = [...g.order, ...extra];
      g.off = { ...g.off, ...Object.fromEntries(extra.map(id => [id, true])) };
      g.place = { ...g.place, ...Object.fromEntries(extra.map(id => [id, g.groups[0]?.id ?? 'g0'])) };
    }
    Object.assign(this.g, g);
    for (const id of g.order) {
      const sec = plan.sections[id];
      this.cfg[id] = sec?.cfg ?? {};
      const def = this.dataDefOf(id);
      if (def) this.data[id] = sec ? sec.data : def.initial(t);
    }
    // The file replaces what was saved: sections that were locked become writable and are written.
    // Written now: a watcher fires only when the in-memory value changes, which it may not (defaults in both).
    if (this.locked.delete(GLOBAL_KEY)) { delete this.saved[GLOBAL_KEY]; this.write(GLOBAL_KEY, this.serializeGlobal()); }
    for (const id of g.order) {
      const key = widgetKey(id);
      if (this.locked.delete(key)) { delete this.saved[key]; this.write(key, this.serializeWidget(id)); }
    }
    this.syncSaveState();
    // The shared history is about the replaced state; a reading is undone with its own snapshot (`restoreSnapshot`).
    this.resetHistory([]);
  }
  /**
   * Reads a whole file with its large records (P3d). Before it is applied, the state it replaces is kept in the record
   * store as one generation (`backupAt`, 「読み込む前に戻す」 after a reload too): the snapshot of the sections and the
   * large records of the placements read. A file without records (written before P3d) leaves the large records alone.
   */
  async importAll(text: string): Promise<ImportDone> {
    const plan = this.planImport(text);
    if (!plan.ok) return plan;
    const rs = this.records;
    const ids = new Set([...plan.g.order, ...Object.keys(plan.sections)]);
    let before: Map<string, unknown> | null = null;
    if (rs && plan.records) {
      try { before = await this.readRecords(rs, ids); } catch { return { ok: false, reason: IMPORT_RECORDS_UNREAD }; }
    }
    const snap = this.snapshot();
    this.applyPlan(plan);
    // Written at once and quietly: the caller says what could not be saved (no 「容量がいっぱい」 toast of the watcher first).
    const left = this.saveAllNow();
    if (rs) {
      await this.keepBackup(rs, { at: this.now(), snap: { ...snap, hist: [] }, ids: [...ids], records: before });
      // A large record that could not be written is not saved either (review 2026-12-10 #36): the caller says so.
      if (plan.records) left.push(...await this.putRecords(rs, ids, plan.records, plan.partial));
    }
    let done = false;
    return {
      ok: true,
      left,
      undo: async () => {
        if (done) return 'done';
        done = true;
        return this.putBack(snap, ids, before);
      },
    };
  }
  private async keepBackup(rs: RecordStore, b: ImportBackup): Promise<void> {
    try {
      await rs.delete(BACKUP_AT_KEY);
      this.ui.backupAt = null;
      await rs.set(BACKUP_KEY, b);
      await rs.set(BACKUP_AT_KEY, b.at);
      this.ui.backupAt = b.at;
    } catch {
      // Not kept: an older one must not pass for the state before this reading. The reading itself goes on.
      await rs.delete(BACKUP_AT_KEY).catch(() => undefined);
      await rs.delete(BACKUP_KEY).catch(() => undefined);
      this.toast(BACKUP_FAILED, 'warn');
    }
  }
  private async dropBackup(rs: RecordStore): Promise<void> {
    this.ui.backupAt = null;
    await rs.delete(BACKUP_AT_KEY).catch(() => undefined);
    await rs.delete(BACKUP_KEY).catch(() => undefined);
  }
  /**
   * 「読み込む前に戻す」: puts back the state kept before the last reading (also after a reload), sections and large
   * records, and forgets it. False when none is kept or it cannot be read.
   */
  async restoreBackup(): Promise<RestoreResult> {
    const rs = this.records;
    if (!rs) return 'none';
    let b: unknown;
    try { b = await rs.get(BACKUP_KEY); } catch { return 'none'; }
    if (!isBackup(b)) return 'none';
    return this.putBack(b.snap, new Set(b.ids), b.records);
  }
  /**
   * Puts back the sections and the large records of `ids` as they were before a reading (undo, 「読み込む前に戻す」). The
   * state kept before the reading is dropped only when everything was saved again, sections and records (review
   * 2026-12-10 #36), so it can be tried again, after a reload too. A record whose keeping is turned off now (「会話を保存」)
   * stays off and is not brought back (`RecordKind.keepOff`).
   */
  private async putBack(s: SectionSnapshot, ids: ReadonlySet<string>, records: ReadonlyMap<string, unknown> | null): Promise<'done' | 'partial'> {
    const rs = this.records;
    const off = this.keptOffNow(ids);
    const left = this.restoreSnapshot(s, off);
    let failed: string[] = [];
    if (rs && records) {
      const want = new Map([...records].filter(([k]) => !off.has(k.slice(0, k.indexOf(':')))));
      failed = await this.putRecords(rs, ids, want);
    }
    if (left.length || failed.length) return 'partial';
    if (rs) await this.dropBackup(rs);
    return 'done';
  }
  /** Placements (of `ids` or placed now) whose record keeping is off now, with the setting (`RecordKind.keepOff`). */
  private keptOffNow(ids: ReadonlySet<string>): Map<string, string> {
    const out = new Map<string, string>();
    for (const rk of Object.values(this.recordKinds)) {
      if (!rk.keepOff) continue;
      for (const id of new Set([...ids, ...this.g.order])) if (kindOf(id) === rk.kind && this.cfgOf(id, rk.keepOff) === false) out.set(id, rk.keepOff);
    }
    return out;
  }
  /**
   * Removes `key` from the state kept before the last reading (review 2026-12-10 #36: a conversation deleted by turning
   * 「会話を保存」 off must not come back with 「読み込む前に戻す」). When the kept state cannot be written again, it is
   * dropped as a whole rather than keep what was deleted.
   */
  async forgetInBackup(key: string): Promise<void> {
    const rs = this.records;
    if (!rs || this.ui.backupAt === null) return;
    try {
      const b = await rs.get(BACKUP_KEY);
      if (!isBackup(b) || !b.records?.has(key)) return;
      b.records.delete(key);
      await rs.set(BACKUP_KEY, b);
    } catch {
      await this.dropBackup(rs);
    }
  }
  /** The settings, layout and records in memory as one string (to tell whether anything changed since). */
  stateSignature(): string {
    // The large records changed since count too: written in this tab, or by another tab (review 2026-12-10 #36: a table
    // edited after a reading, here or in another tab).
    return JSON.stringify([this.g, this.cfg, this.data, this.records?.writes() ?? 0, this.recordsSeen]);
  }
  /** See `SectionSnapshot`. Take it right before `importJson`; `restoreSnapshot` undoes the reading. */
  snapshot(): SectionSnapshot {
    const bytes = new Map<string, string>();
    try {
      for (const k of this.store.keys()) {
        if (!k.startsWith(KEY_PREFIX)) continue;
        const v = this.store.get(k);
        if (v !== null) bytes.set(k, v);
      }
    } catch { /* storage unavailable: only the in-memory state is restored */ }
    return {
      g: JSON.stringify(this.g), cfg: JSON.stringify(this.cfg), data: JSON.stringify(this.data),
      bytes, saved: { ...this.saved }, pending: new Map(this.pending), locked: new Map(this.locked),
      hist: [...this.hist], page: this.ui.page,
    };
  }
  /**
   * Puts back what `snapshot` took: the state in memory, the saved bytes of every section as they were (sections the
   * reading created are removed; locked sections get their original bytes), and the shared history before the reading.
   * The restored state is the saved state, so nothing is written afterwards unless it differs.
   */
  /**
   * Returns the sections the store did not take (full): they stay pending (the save problem band, retried on the next
   * write) and the caller says so (review 2026-12-10 #36). `keepOff`: placements whose setting stays false (`putBack`).
   */
  restoreSnapshot(s: SectionSnapshot, keepOff: ReadonlyMap<string, string> = new Map()): string[] {
    const replace = (target: Record<string, unknown>, src: Record<string, unknown>): void => {
      for (const k of Object.keys(target)) if (!(k in src)) delete target[k];
      Object.assign(target, src);
    };
    Object.assign(this.g, JSON.parse(s.g) as GlobalSection);
    // Set before it is put in: the setting never turns on on the way (the chat's runner would write the conversation).
    const cfg = JSON.parse(s.cfg) as Record<string, Record<string, FieldValue>>;
    for (const [id, k] of keepOff) cfg[id] = { ...cfg[id], [k]: false };
    replace(this.cfg, cfg);
    replace(this.data, JSON.parse(s.data) as Record<string, unknown>);
    const left = new Map<string, string>();
    try {
      for (const k of this.store.keys()) if (k.startsWith(KEY_PREFIX) && !s.bytes.has(k)) this.store.remove(k);
    } catch { /* what could not be removed is not read (the order says what there is) */ }
    for (const [k, v] of s.bytes) {
      try { if (this.store.get(k) !== v) this.store.set(k, v); } catch { left.set(k, v); }
    }
    this.saved = { ...s.saved };
    for (const k of left.keys()) delete this.saved[k];
    this.pending = new Map([...s.pending, ...left]);
    this.locked = new Map(s.locked);
    // The settings kept off are written over what the snapshot had (quietly: the caller says what was not saved).
    this.quietSave = true;
    try {
      for (const id of keepOff.keys()) if (this.g.order.includes(id)) this.write(widgetKey(id), this.serializeWidget(id));
    } finally {
      this.quietSave = false;
    }
    this.saveFailing = this.pending.size > 0;
    this.syncSaveState();
    this.resetHistory(s.hist);
    this.go(s.page, false);
    return [...this.pending.keys()];
  }
  private resetHistory(hist: readonly string[]): void {
    this.hist = [...hist];
    this.histLast = 0;
    this.undoing = false;
    this.histLostToRemote = false;
    this.histSig = this.histSignature();
  }
  /** `dashboard-年月日.json` (実装ガイド 5章). */
  exportName(): string {
    const d = new Date(this.now());
    const p2 = (n: number): string => String(n).padStart(2, '0');
    return 'dashboard-' + String(d.getFullYear()) + p2(d.getMonth() + 1) + p2(d.getDate()) + '.json';
  }
  /**
   * ファイルに保存. 「保存しました」 and the last-export date only after the file was written (`saved`);
   * a plain download only reports that saving started (`started`), because its completion cannot be observed.
   * Cancel or failure leaves the last-export date unchanged.
   */
  async exportFile(): Promise<SaveResult> {
    let r: SaveResult = 'fail';
    const save = this.onExport;
    if (save) {
      let missed = false;
      try {
        const e = await this.exportAll();
        missed = e.missed;
        r = await save(e.text, this.exportName());
      } catch { r = 'fail'; }
      if (missed && (r === 'saved' || r === 'started')) this.toast(EXPORT_MISSED, 'warn');
    }
    if (r === 'saved' || r === 'started') {
      this.g.lastExp = this.now();
      this.toast(r === 'saved' ? '設定と記録をファイルに保存しました' : 'ファイルの保存を始めました', 'ok');
    } else if (r === 'fail') {
      this.toast('ファイルに保存できませんでした', 'warn');
    }
    return r;
  }
  /** 初期状態に戻す / ミニマル構成. */
  resetLayout(): void {
    const d = defaultGlobal(this.now());
    // Extra placements (`links#2`) stay, unplaced, so their records are kept (実装ガイド 7.5「外したウィジェットの区画は残し」).
    const extra = this.g.order.filter(id => !(id in REGISTRY));
    const first = d.groups[0]?.id ?? 'g0';
    Object.assign(this.g, {
      groups: d.groups,
      place: { ...d.place, ...Object.fromEntries(extra.map(id => [id, first])) },
      order: [...d.order, ...extra],
      sizes: {},
      off: { ...d.off, ...Object.fromEntries(extra.map(id => [id, true])) },
      pins: {}, lockSz: {}, pgW: {},
    });
    this.ui.page = 0;
  }
}
