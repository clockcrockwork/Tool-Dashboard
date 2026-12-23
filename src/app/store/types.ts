import type { FieldValue, Size } from '../registry/registry';
import type { Board, Pin } from '../layout/layout';

/** 全体設定 (gs). 仕様書 4章・実装ガイド 6章. */
export type GlobalSettings = {
  /** null = 自動 */
  theme: 'light' | 'dark' | null;
  /** accent index 0..4 (ブルー, ティール, バイオレット, ローズ, スレート) */
  acc: number;
  /** ガラスの透明感 0..100 */
  glass: number;
  /** 角の丸み 8..36 */
  rad: number;
  /** ウィジェットの大きさ 0 小 / 1 中 / 2 大 */
  dens: number;
  wheel: boolean;
  autoq: boolean;
  keys1: boolean;
  /** home board id ('' = first board) */
  home: string;
  /** 中身を隠す */
  veil: boolean;
  /** ローカルAIのモデルの区分（仕様書 8章、実装ガイド 6章 `aiCfg`）. */
  aiModel: '軽量' | '標準' | '高品質';
  /** ローカルAIの動かし方（自動は WebGPU があれば GPU、無ければ CPU）. */
  aiEngine: '自動' | 'GPU' | 'CPU';
};

/** Persisted layout + global state (区画「全体」). */
export type GlobalSection = {
  gs: GlobalSettings;
  groups: Board[];
  place: Record<string, string>;
  order: string[];
  sizes: Record<string, Size>;
  off: Record<string, boolean>;
  pins: Record<string, Pin>;
  lockSz: Record<string, boolean>;
  pgW: Record<string, boolean>;
  catHist: string[];
  seenW: string[];
  lastExp: number;
  since: number;
  nagAt: number;
  tourDone: boolean;
  /** 折りたたみの節の開閉 (this device only) */
  dsO: Record<string, boolean>;
};

export type WidgetCfg = Record<string, FieldValue>;

/**
 * Per-kind record definition (実装ガイド 4章 `store`, 7.5). Keyed by kind in `WIDGET_DATA`; every placement of the
 * kind keeps its own record in its own section (`w:links`, `w:links#2`).
 */
export type WidgetDataDef<T> = Readonly<{
  /** Version of the record's shape. Saved as `dv` in the section; bump it when the shape changes. */
  version: number;
  initial: (now: number) => T;
  /** Return null to reject (the section is then kept read-only, not overwritten). Unknown fields must be dropped. */
  sanitize: (raw: unknown, now: number) => T | null;
  /**
   * Moves a record saved with an older `dv` (`from`) to the current shape, before `sanitize`. Return null (or throw)
   * when it cannot; without `migrate` an older record is treated like a newer one (kept, not overwritten).
   */
  migrate?: (raw: unknown, from: number) => unknown;
  /** Records excluded from saving (e.g. chat when 「会話を保存」 is off). */
  toSaved?: (data: T, cfg: (key: string) => FieldValue | undefined) => unknown;
}>;

export type ToastKind = 'info' | 'ok' | 'warn';
export type ToastAct = { label: string; fn: () => void };
/**
 * `stay`: stays until its action is pressed (a ringing alarm; review 2026-12-04 #23) and is never pushed out by newer toasts.
 * `of` / `veil`: a notice of a placement. While that placement is hidden in public, `veil` is shown instead of `text` — also
 * for a notice already on screen when 「人前では隠す」 is turned on (利用者の決定 2026-12-05 U10). Its action stays as it is.
 */
export type Toast = {
  id: number; text: string; kind: ToastKind; act: ToastAct | null; spin?: boolean; out?: boolean; stay?: boolean; of?: string; veil?: string;
};

export type Panel = 'none' | 'global' | 'index' | 'add' | 'widget' | 'help' | 'devices';

export type DialogSpec = {
  title: string;
  msg: string;
  /** two buttons = irreversible confirmation (focus on キャンセル) */
  two: boolean;
  okLabel: string;
  bad?: boolean;
  onOk?: () => void;
  /** Label of the cancel button (default キャンセル). */
  cancelLabel?: string;
  /** Called on キャンセル (button, Esc, the scrim) instead of the 「キャンセルしました」 toast. */
  onCancel?: () => void;
  /** A third choice between キャンセル and OK (the share target's 「メモに入れる」, P4g). Closes the dialog, then calls `fn`. */
  alt?: { label: string; fn: () => void };
  /** Text shown as is under the message, in a scrolling box (the code of a script to confirm, P4e). */
  code?: string;
  /** One line under `code` (its length and what it is given). */
  codeNote?: string;
};

export type MenuSpec = {
  kind: 'widget' | 'select';
  /** widget id for widget menu; key for select menu */
  id: string;
  x: number;
  y: number;
  /** origin for animation */
  origin: string;
  dock: '' | 'sheet';
};

/** Where a menu was opened from, in `.dash` coordinates, plus the root size (prototype `mn.a`, `rw`, `rh`). */
export type MenuAnchor = {
  l: number;
  t: number;
  w: number;
  h: number;
  rw: number;
  rh: number;
  /** listbox name for the select menu (「ホーム」「場所」…) */
  al: string;
};

/** 知らせの帯 `.rcv` (受け渡しの知らせ). The share widget fills this in P2. */
export type NoticeBar = {
  /** icon path */
  d: string;
  text: string;
  /** main action label (「確認」「コピー」「受け渡しを開く」…) */
  al: string;
  act: () => void;
  /** time of the newest item; closing hides the bar until something newer arrives */
  t: number;
};

/** Ephemeral UI state (not persisted). */
export type UiState = {
  t: number;
  page: number;
  edit: boolean;
  panel: Panel;
  sel: string | null;
  addFrom: 'none' | 'index' | 'edit' | 'empty';
  devFrom: 'global' | 'share' | 'none';
  /** add target board id */
  tgt: string | null;
  ret: Panel | null;
  temp: string | null;
  big: string | null;
  dlg: DialogSpec | null;
  toasts: Toast[];
  tour: number;
  peek: Record<string, boolean>;
  flash: string | null;
  catQ: string;
  mn: MenuSpec | null;
  mnQ: string;
  online: boolean;
  /**
   * Save problems, shown until they are gone (利用者の決定 2026-12-08: a toast of a few seconds was all, while changes
   * were not saved): the sections kept read-only (newer or broken, never written), and whether some writes failed.
   */
  saveLocked: number;
  saveFailing: boolean;
  /** The save problem band was put away (「しまう」): the bottom bar keeps a mark until the problem is gone or a new one comes. */
  saveBandHidden: boolean;
  /** When the state before the last reading (import) was kept (P3d, 「読み込む前に戻す」), null when none is kept. */
  backupAt: number | null;
  /** 新しい版の帯 */
  upd: boolean;
  updLater: boolean;
  /** Menu anchor (overlays). Set together with `mn`. */
  mnAt?: MenuAnchor | null;
  /** ページ読み込みの帯 `.pgb` */
  pageLoad?: boolean;
  /** 受け渡しの知らせ `.rcv` */
  rcv?: NoticeBar | null;
  /** ×で閉じた時刻 (prototype `rcvHide`) */
  rcvHide?: number;
  /**
   * 未読の件数 by placement (受け渡し; 利用者の決定 2026-11-30). Written by the kind's runner from its records, not saved. The
   * 一覧 button shows the total as its badge, the 一覧 sheet the count of each placement, and the tab title a 「(N)」 prefix.
   * Only counts (never content), so they show while hidden in public too.
   */
  unread?: Record<string, number>;
};

export type PersistedSnapshot = {
  global: GlobalSection;
  cfg: Record<string, WidgetCfg>;
  data: Record<string, unknown>;
};
