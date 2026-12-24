/**
 * Widget registry (登録表). Values are ported from the prototype
 * (design/claude-design/Main.dc.html, `R()` and `META`). See 実装ガイド 4章「登録の項目」.
 *
 * - `s` default size [cols, rows], `min`/`max` size limits, `pg` can go full-screen,
 *   `ts` temporary-use size, `vd` input-first (front display on phones), `multi` can be placed multiple times,
 *   `net` network kind, `perm` permissions, `f` per-widget settings fields.
 * - Items the prototype lacks (実装ガイド 4章「足りない」, review #6): `priv` default of 「人前では隠す」 (仕様書 3章; independent
 *   of `vd`), `states` the shared states the frame may show, `refresh` how the widget updates, `keys` keys used only inside
 *   the widget, `lazy` do not render until shown. `icon` stays undefined until decided (実装ガイド 7.6). `share`: a placement
 *   may use another placement's record instead of its own, chosen in its settings (P3e, 利用者の決定 2026-12-13; `SHARE`).
 *   `store` (record name and version) is not duplicated here: see `storeOf()` in `./store-ref.ts` (from `WIDGET_DATA`).
 * - `run` the run lifetime and how a run starts (`RunLife`, p2a-followup.md 1章). Display updates stay in `refresh` only.
 *   Kinds with `perm: ['notify']` notify through `src/app/runtime/notify.ts`; their 通知の設定 is the `tg` field `notify`
 *   when the kind has one (ポモドーロ「完了を通知」、ハビット「達成を通知」、カウントダウン「当日に通知」), else always on (アラーム: the switches are the setting).
 * - `perm` (現在地・通知・マイク・クリップボード): the permission request is the shared one (`src/app/runtime/permission.ts`,
 *   drawn by the frame in place of the content); a kind may ask only for the permissions listed here, and every kind with a
 *   `perm` has the state `perm` (`registry.test.ts`).
 * - `REGISTRY_ORDER` is the catalog order (5 categories + local AI); `DEFAULT_ORDER` is the board order.
 */
import { WIDGET_HELP } from './help';

export type FieldType = 'tg' | 'sg' | 'st' | 'rg' | 'tx' | 'tm' | 'dt';
export type FieldValue = string | number | boolean;
export type Field = Readonly<{
  k: string;
  /** Prototype-only setting (実装ガイド 付録「確認用の機能」): shown only in development builds. */
  dev?: boolean;
  t: FieldType;
  l: string;
  d: FieldValue;
  o?: readonly string[];
  min?: number;
  max?: number;
  step?: number;
  u?: string;
  /** Shown only while another setting has one of these values (P4a: グラフの「値」は「データ」が手入力のときだけ). */
  on?: readonly [string, readonly string[]];
  /** `sg` whose choices are the placements of this kind (P4a: グラフの「表」). The value is a placement ID, '' = the first. */
  pick?: string;
  /**
   * Where the widget sends requests (P4b: 天気・傘の「取得先の URL」). A value other than the default is never taken from a
   * read file (review 2026-12-16 #45): it falls back to the default, and the confirmation says so. Typed in the settings only.
   */
  dest?: boolean;
}>;
export type Category = '時間' | '予定と記録' | '情報' | '道具' | 'ローカルAI' | 'データ表示';
export type NetKind = '' | 'data' | 'dl' | 'own';
export type Permission = 'geo' | 'notify' | 'mic' | 'clipboard';
export type Size = readonly [number, number];
/** A key of `keys` (`KeyboardEvent.key` names; `Digit1-9` = the digit keys 1–9). */
export type KeyBase =
  | 'Tab' | 'Enter' | 'Escape' | 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'PageUp' | 'PageDown' | 'Home' | 'End'
  | 'Digit1-9';
/** A key with its modifiers (`Mod` = Ctrl/⌘), e.g. `Shift+Tab`, `Mod+Enter`, `Alt+Digit1-9`. */
export type KeyName = `${'' | 'Mod+' | 'Alt+' | 'Shift+' | 'Mod+Shift+'}${KeyBase}`;
/**
 * States a widget can show (実装ガイド 4章 `states`): 読み込み中 `load`, 更新中 `stale`, 空 `empty`, 失敗 `err`
 * (the frame's state overlay `.sto`, 仕様書 3章「状態」), 古い内容 `old` (net: data offline: the filled dot and the last
 * content), 許可待ち `perm` (the permission card in place of the content, 実装ガイド 4章「通信と許可の出し方」).
 * The empty state of records the user writes (TODO, メモ…) is part of the widget's own content (`.empt`), not listed here.
 */
export type WidgetState = 'load' | 'stale' | 'empty' | 'err' | 'old' | 'perm';
/** States drawn by the frame's overlay `.sto`. */
export const OVERLAY_STATES: readonly WidgetState[] = ['load', 'stale', 'empty', 'err'];
/**
 * How a widget updates by itself (実装ガイド 4章 `refresh`, 仕様書 3章「段階表示」). `every`: seconds between updates
 * (null = not decided yet; set with the real data source in P4). `visible`: update only while its screen is shown
 * (true for every kind: 未配置・表示中でない画面では更新しない).
 */
export type Refresh = Readonly<{ every: number | null; visible: boolean }>;
/**
 * 実行の寿命と開始の条件 (p2a-followup.md 1章「登録に足す『実行の分類』」). 表示の更新は `refresh` だけで表し、ここに重ねない
 * （ポモドーロは残りの描き直しが `refresh`、完了の判定が `continuous`）。実行状態は保存しない（実装ガイド 6章）。
 *
 * | 値 | 分類 | 始まり → 終わり | 配置・表示との関係 |
 * | --- | --- | --- | --- |
 * | `none` | 受動（`refresh` があれば表示更新） | 入力・操作のときだけ変わる | 表示更新は見えている間だけ（`refresh.visible`） |
 * | `continuous` | 継続実行 | 明示して始める → 止める・一時停止・完了 | 関係しない（外しても・閉じても続く） |
 * | `watch` | 時刻・イベントの監視 | 設定でオン・接続 → オフ・解除。期限やイベントを待つ | 関係しない（未配置でも見張る） |
 * | `request` | 要求実行 | 明示した Run → 終了・失敗・取消・上限 | 表示や配置で勝手に Run しない |
 *
 * 期限を Dashboard が見張る種類（アラーム・ポモドーロ）は、`src/widgets/index.ts` の `WIDGET_RUNNERS` に処理を登録する
 * （`src/app/runtime/runtime.ts`）。開始時刻から計算できるもの（ストップウォッチ）は処理を登録せず、見えない間は時を刻まない。
 */
export type RunLife = 'none' | 'continuous' | 'watch' | 'request';
/** Names of the classes (p2a-followup.md 1章の表). `none` is 受動, or 表示更新 when the kind has `refresh`. */
export const RUN_CLASS: Readonly<Record<RunLife, string>> = {
  none: '受動', continuous: '継続実行', watch: '時刻・イベントの監視', request: '要求実行',
};

export type WidgetDef = Readonly<{
  id: string;
  n: string;
  cat: Category;
  kw: string;
  s: Size;
  min: Size;
  max: Size;
  pg: boolean;
  ts?: Size;
  vd: boolean;
  multi: boolean;
  net: NetKind;
  perm: readonly Permission[];
  f: readonly Field[];
  /** 「人前では隠す」 default (仕様書 3章). Independent of `vd`. */
  priv: boolean;
  states: readonly WidgetState[];
  /** Undefined: the widget does not update by itself. */
  refresh?: Refresh;
  /** 実行の寿命と開始の条件 (`RunLife`). */
  run: RunLife;
  /** Keys handled inside the widget only (`Mod` = Ctrl/⌘). Checked against the shell keys; shown in 操作ヒント later. */
  keys: readonly KeyName[];
  /**
   * Heavy widget: rendered only while its screen is the current or a neighbouring one, in the front view or temporary use
   * (実装ガイド 8章「開く速さ」). Off for every kind so far.
   */
  lazy: boolean;
  /** その他メニューの「使い方」の 1〜2 文 (P5b, `./help.ts`). */
  help: string;
  /** 線のアイコン (not decided yet). */
  icon?: string;
  /**
   * A placement may use another placement's record (its 「記録」 setting, `cfg.src`) instead of its own (実装ガイド 7.4・7.6,
   * P3e). Off by default: every placement keeps its own record, and sharing is only what the user chooses.
   */
  share: boolean;
}>;

type Base = { n: string; s: Size; f: readonly Field[]; pg?: boolean; ts?: Size; vd?: boolean };
type Meta = readonly [Category, number, number, string, string];

const weekStart: Field = { k: 'start', t: 'sg', l: '週の始まり', o: ['月', '日'], d: '月' };
/**
 * グラフの取り先（P4a、docs/lgd/p4.md）: 「データ」で見本（プロトタイプの値、既定）・手入力・表を選ぶ。見出し・単位はあるグラフだけ.
 * 「値」は手入力のときだけ、「表」「値の列」は表のときだけ出す.
 */
const FD3 = ['見本', '手入力', '表'] as const;
function chartFields(o: readonly string[], title?: string, unit?: string): Field[] {
  return [
    { k: 'fd', t: 'sg', l: 'データ', o, d: o[0] ?? '' },
    ...(title === undefined ? [] : [{ k: 'ttl', t: 'tx', l: '見出し', d: title } as const]),
    ...(unit === undefined ? [] : [{ k: 'unit', t: 'tx', l: '単位', d: unit } as const]),
    { k: 'vals', t: 'tx', l: '値（「ラベル 値」をカンマか改行で区切る）', d: '', on: ['fd', ['手入力']] },
    { k: 'tbl', t: 'sg', l: '表', d: '', pick: 'table', on: ['fd', ['表']] },
    { k: 'col', t: 'tx', l: '値の列（ラベルはA列）', d: 'B', on: ['fd', ['表']] },
  ];
}

/**
 * 天気・傘の取り先（P4b、docs/lgd/p4.md「P4b 天気・傘」）. 既定は見本（未接続の輪。何も外へ送らない）。
 * Open-Meteo を選ぶと「場所」と「取得先の URL」が出る（自分で立てた取得先にも変えられる。実装ガイド 7.1）.
 */
const WX_FD = ['見本', 'Open-Meteo'] as const;
const WX_PLACES = ['東京', '大阪', '札幌', '福岡', '那覇', '現在地'] as const;
function forecastFields(): Field[] {
  return [
    { k: 'fd', t: 'sg', l: 'データ', o: WX_FD, d: '見本' },
    { k: 'loc', t: 'sg', l: '場所', o: WX_PLACES, d: '東京', on: ['fd', ['Open-Meteo']] },
    { k: 'api', t: 'tx', l: '取得先の URL', d: 'https://api.open-meteo.com/v1/forecast', dest: true, on: ['fd', ['Open-Meteo']] },
  ];
}

/** `y` is the current year (countdown default date). */
function base(y: number): Record<string, Base> {
  return {
    clock: { n: '時計', pg: true, s: [2, 1], f: [{ k: 'sec', t: 'tg', l: '秒を表示', d: true }, { k: 'h12', t: 'tg', l: '12時間表示', d: false }] },
    weather: { n: '天気', s: [2, 1], f: [...forecastFields(), { k: 'unit', t: 'sg', l: '単位', o: ['°C', '°F'], d: '°C' }] },
    rain: { n: '傘', s: [2, 1], f: [...forecastFields(), { k: 'demo', dev: true, t: 'sg', l: 'サンプル', o: ['あとで降る', 'いま雨', '降らない'], d: 'あとで降る', on: ['fd', ['見本']] }] },
    sun: { n: '日の出・日の入り', s: [2, 1], f: [{ k: 'loc', t: 'sg', l: '場所', o: ['東京', '大阪', '札幌', '福岡', '那覇', '現在地'], d: '東京' }] },
    gantt: { n: 'タイムスケジュール', s: [4, 1], f: [{ k: 'now', t: 'tg', l: '現在時刻の線', d: true }] },
    todo: { n: 'TODO', vd: true, s: [2, 2], f: [{ k: 'hide', t: 'tg', l: '完了を隠す', d: false }, { k: 'bar', t: 'tg', l: '定型ボタンを表示', d: false }] },
    agenda: { n: '予定', vd: true, s: [2, 2], f: [{ k: 'lead', t: 'sg', l: '通知', o: ['しない', '開始時', '10分前', '30分前', '1時間前', '3時間前', '1日前'], d: '1時間前' }] },
    music: { n: 'ミュージック', s: [2, 2], f: [] },
    month: { n: '月間カレンダー', s: [2, 2], f: [weekStart] },
    habit: { n: 'ハビット', s: [2, 1], f: [{ k: 'notify', t: 'tg', l: '達成を通知', d: true }] },
    pomo: { n: 'ポモドーロ', s: [2, 1], f: [{ k: 'min', t: 'st', l: '集中する時間', min: 5, max: 90, step: 5, d: 25, u: '分' }, { k: 'notify', t: 'tg', l: '完了を通知', d: true }] },
    week: { n: '週間カレンダー', s: [4, 1], f: [weekStart] },
    links: { n: 'クイックリンク', s: [2, 1], f: [] },
    today: { n: '今日は何の日', s: [2, 1], f: [] },
    alarm: { n: 'アラーム', s: [2, 1], f: [{ k: 'a1', t: 'tm', l: 'アラーム1の時刻', d: '07:00' }, { k: 'a2', t: 'tm', l: 'アラーム2の時刻', d: '22:30' }] },
    toast: { n: 'トースト通知', s: [2, 1], f: [{ k: 'pos', t: 'sg', l: '表示位置', o: ['上', '下'], d: '上' }, { k: 'dur', t: 'st', l: '表示秒数', min: 2, max: 8, d: 3, u: '秒' }] },
    bar: { n: '棒グラフ', s: [3, 2], f: chartFields(FD3, '集中時間', 'h') },
    // 設定「データ」（P4c、docs/lgd/p4.md「P4c GitHub PR」）: 既定は見本（未接続の輪。何も外へ送らない）。GitHub を選ぶと
    // 「リポジトリ」が出る。トークンは設定に入れない（この端末にだけ置く。`widgets/github/token.ts`）.
    github: { n: 'GitHub PR', s: [3, 2], f: [
      { k: 'fd', t: 'sg', l: 'データ', o: ['見本', 'GitHub'], d: '見本' },
      { k: 'repo', t: 'tx', l: 'リポジトリ（owner/repo）', d: '', on: ['fd', ['GitHub']] },
    ] },
    calc: { n: '電卓', s: [2, 3], f: [] },
    // P4d（docs/lgd/p4.md「P4d RSS」）: 「データ」で 見本（既定）・中継。中継のときだけ「中継の URL」（`dest`: 読み込んだデータからは
    // 取らない）。購読するフィードは設定シートの行で編集する記録（`widgets/rss/data.ts` の `subs`）.
    rss: { n: 'RSS', s: [3, 3], f: [
      { k: 'fd', t: 'sg', l: 'データ', o: ['見本', '中継'], d: '見本' },
      { k: 'relay', t: 'tx', l: '中継の URL', d: '', dest: true, on: ['fd', ['中継']] },
    ] },
    color: { n: 'カラーピッカー', s: [3, 2], f: [] },
    memo: { n: 'メモ', vd: true, s: [2, 2], f: [{ k: 'size', t: 'st', l: '文字サイズ', min: 12, max: 20, d: 14, u: 'px' }, { k: 'bar', t: 'tg', l: '書式ボタンを表示', d: true }, { k: 'count', t: 'tg', l: '文字数を表示', d: false }, { k: 'expand', t: 'tg', l: 'スマホで入力時に前面表示', d: true }] },
    pie: { n: '円グラフ', s: [2, 1], f: chartFields(FD3) },
    donut: { n: 'ドーナツグラフ', s: [1, 1], f: [{ k: 'fd', t: 'sg', l: 'データ', o: ['TODO', '手入力'], d: 'TODO' }, { k: 'vals', t: 'tx', l: '値（済み/全部。例: 3/8）', d: '', on: ['fd', ['手入力']] }] },
    search: { n: '検索', s: [3, 1], f: [{ k: 'eng', t: 'sg', l: '検索先', o: ['Google', 'Bing', 'DuckDuckGo', 'Yahoo!'], d: 'Google' }, { k: 'url', t: 'tx', l: '独自の検索URL（%s が検索語）', d: '' }, { k: 'tab', t: 'tg', l: '新しいタブで開く', d: false }] },
    heat: { n: 'ヒートマップ', s: [3, 1], f: chartFields(FD3) },
    counter: { n: 'カウンター', s: [2, 2], f: [{ k: 'step', t: 'sg', l: 'ステップ', o: ['1', '5', '10'], d: '1' }] },
    slides: { n: 'スライドショー', s: [2, 2], f: [{ k: 'auto', t: 'tg', l: '自動再生', d: true }, { k: 'sec', t: 'st', l: '間隔', min: 2, max: 10, d: 4, u: '秒' }] },
    clip: { n: 'クリップボード', vd: true, s: [2, 2], f: [] },
    convert: { n: '単位換算', s: [2, 2], f: [] },
    stopwatch: { n: 'ストップウォッチ', s: [2, 2], f: [] },
    world: { n: '世界時計', s: [2, 1], f: [] },
    sketch: { n: 'スケッチ', vd: true, pg: true, s: [2, 2], f: [{ k: 'bar', t: 'tg', l: 'ツールバーを表示', d: true }] },
    pass: { n: 'パスワード生成', s: [2, 2], f: [] },
    line: { n: '折れ線グラフ', s: [2, 1], f: chartFields(FD3, '訪問') },
    meter: { n: 'メーター', s: [2, 1], f: [] },
    // 「当日に通知」は利用者の決定（2026-11-29、p2a-followup.md 7章）でプロトタイプに足した.
    countdown: { n: 'カウントダウン', s: [2, 1], f: [{ k: 'label', t: 'tx', l: '名前', d: '年末まで' }, { k: 'date', t: 'dt', l: '日付', d: String(y) + '-12-31' }, { k: 'notify', t: 'tg', l: '当日に通知', d: true }] },
    dice: { n: 'サイコロ', s: [1, 1], f: [{ k: 'sides', t: 'sg', l: '面の数', o: ['6', '10', '20'], d: '6' }] },
    timelog: { n: 'タイムログ', vd: true, s: [2, 3], f: [{ k: 'sec', t: 'tg', l: '秒まで記録', d: false }, { k: 'bar', t: 'tg', l: '定型ボタンを表示', d: true }] },
    punch: { n: '打刻', s: [2, 2], f: [{ k: 'log', t: 'tg', l: 'タイムログにも記録', d: true }] },
    mixer: { n: '環境音ミキサー', s: [2, 2], f: [] },
    quote: { n: '名言', s: [2, 1], f: [] },
    recorder: { n: '録音', s: [2, 2], f: [] },
    share: { n: '受け渡し', vd: true, s: [2, 3], f: [] },
    split: { n: '割り勘', s: [2, 2], f: [{ k: 'mode', t: 'sg', l: '端数の扱い', o: ['多めに集める', '幹事が払う'], d: '多めに集める' }] },
    tax: { n: '税込・税抜', s: [2, 2], f: [{ k: 'rates', t: 'tx', l: '税率（%、カンマ区切り）', d: '10, 8' }, { k: 'round', t: 'sg', l: '1円未満', o: ['切り捨て', '四捨五入', '切り上げ'], d: '切り捨て' }] },
    table: { n: '表', vd: true, s: [3, 3], f: [] },
    script: { n: 'スクリプト', vd: true, s: [3, 3], ts: [5, 4], f: [{ k: 'limit', t: 'sg', l: '実行時間の上限', o: ['5秒', '10秒', '60秒', 'なし'], d: '10秒' }] },
    imgconv: { n: '画像変換', s: [2, 2], f: [{ k: 'fmt', t: 'sg', l: '形式', o: ['WebP', 'JPEG', 'PNG', 'AVIF'], d: 'WebP' }, { k: 'q', t: 'rg', l: '品質', min: 40, max: 100, d: 80 }, { k: 'max', t: 'sg', l: '長辺(px)', o: ['元のまま', '2048', '1280', '800'], d: '元のまま' }] },
    translate: { n: '翻訳', vd: true, s: [2, 2], f: [{ k: 'tone', t: 'sg', l: '文体', o: ['自然', '丁寧', '簡潔'], d: '自然' }, { k: 'bar', t: 'tg', l: '補助ボタンを表示', d: true }, { k: 'expand', t: 'tg', l: 'スマホで入力時に前面表示', d: true }] },
    chat: { n: 'AIチャット', vd: true, s: [2, 3], f: [{ k: 'len', t: 'sg', l: '応答の長さ', o: ['短め', '普通', '長め'], d: '普通' }, { k: 'keep', t: 'tg', l: '会話を保存', d: true }, { k: 'bar', t: 'tg', l: '定型ボタンを表示', d: true }, { k: 'expand', t: 'tg', l: 'スマホで入力時に前面表示', d: true }] },
  };
}

/** Catalog metadata: [category, minCols, minRows, flags, search keywords]. Order = catalog order. */
const META: Readonly<Record<string, Meta>> = {
  clock: ['時間', 1, 1, 'm', 'とけい クロック 時刻 じかん'], world: ['時間', 2, 1, 'm', 'せかいどけい タイムゾーン 時差'], alarm: ['時間', 1, 1, 'p:notify', 'あらーむ 目覚まし'], pomo: ['時間', 1, 1, 'p:notify', 'ぽもどーろ 集中 タイマー'], stopwatch: ['時間', 1, 1, '', 'すとっぷうぉっち 計測 タイマー'], countdown: ['時間', 1, 1, 'm p:notify', 'かうんとだうん 残り日数 記念日'], timelog: ['時間', 2, 2, '', 'たいむろぐ 記録 作業'], punch: ['時間', 2, 1, '', 'だこく 出勤 勤怠'], gantt: ['時間', 3, 1, '', 'たいむすけじゅーる ガント 予定'],
  todo: ['予定と記録', 2, 2, '', 'とぅどぅ やること タスク'], agenda: ['予定と記録', 2, 1, 'p:notify', 'よてい 予定表 カレンダー'], month: ['予定と記録', 2, 2, '', 'げっかん カレンダー 月'], week: ['予定と記録', 3, 1, '', 'しゅうかん カレンダー 週'], habit: ['予定と記録', 1, 1, 'm p:notify', 'はびっと 習慣'], memo: ['予定と記録', 2, 1, 'm', 'めも ノート'], counter: ['予定と記録', 2, 1, 'm', 'かうんたー 数える'], recorder: ['予定と記録', 2, 1, 'p:mic', 'ろくおん 録音 マイク ボイスメモ'], sketch: ['予定と記録', 2, 2, '', 'すけっち 手書き お絵かき'],
  search: ['情報', 2, 1, '', 'けんさく 検索 グーグル'], weather: ['情報', 1, 1, 'n p:geo', 'てんき 気温'], rain: ['情報', 2, 1, 'n p:geo', 'かさ 雨 降水'], sun: ['情報', 2, 1, 'm p:geo', 'ひので ひのいり 日の出'], links: ['情報', 2, 1, 'm', 'くいっくりんく ブックマーク リンク'], rss: ['情報', 2, 2, 'n m', 'あーるえすえす フィード ニュース'], github: ['情報', 2, 2, 'n', 'ぎっとはぶ プルリクエスト PR'], today: ['情報', 2, 1, 'n', 'きょうはなんのひ 記念日'], quote: ['情報', 2, 1, '', 'めいげん ことば'],
  share: ['道具', 2, 2, 'n:own p:clipboard', 'うけわたし 送る 共有 端末'], calc: ['道具', 2, 2, '', 'でんたく 計算'], split: ['道具', 2, 2, '', 'わりかん 割り勘 精算'], tax: ['道具', 2, 2, '', 'ぜいこみ 消費税 税抜'], table: ['道具', 2, 2, 'm', 'ひょう 表計算 テーブル'], script: ['道具', 2, 2, 'm p:clipboard', 'すくりぷと JavaScript ブックマークレット'], imgconv: ['道具', 2, 2, '', 'がぞうへんかん 画像 WebP 圧縮'], convert: ['道具', 2, 2, '', 'たんいかんさん 単位 換算'], pass: ['道具', 2, 2, '', 'ぱすわーど 生成'], color: ['道具', 2, 2, '', 'からーぴっかー 色'], clip: ['道具', 2, 2, 'p:clipboard', 'くりっぷぼーど コピー 履歴'], dice: ['道具', 1, 1, '', 'さいころ ダイス 乱数'], mixer: ['道具', 2, 1, '', 'かんきょうおん 環境音 ホワイトノイズ'], music: ['道具', 2, 1, '', 'みゅーじっく 音楽 再生'], slides: ['道具', 2, 1, '', 'すらいどしょー 写真'], toast: ['道具', 2, 1, '', 'とーすと 通知'],
  chat: ['ローカルAI', 2, 2, 'n:dl', 'えーあい チャット 生成AI'], translate: ['ローカルAI', 2, 2, 'n:dl', 'ほんやく 翻訳 英語'],
  bar: ['データ表示', 2, 1, 'm', 'ぼうぐらふ 棒グラフ チャート'], line: ['データ表示', 2, 1, 'm', 'おれせんぐらふ 折れ線 推移'], pie: ['データ表示', 2, 1, 'm', 'えんぐらふ 円グラフ 割合'], donut: ['データ表示', 1, 1, 'm', 'どーなつぐらふ 進み具合'], heat: ['データ表示', 3, 1, 'm', 'ひーとまっぷ 草 活動'], meter: ['データ表示', 1, 1, 'm', 'めーたー 使用率 すてーたす 状態 ばってりー 電池 すとれーじ めもり'],
};

/**
 * Kinds whose placements may use another placement's record (P3e, 利用者の決定 2026-12-13: 必要最低限). Only the records
 * kept in the placement's own section; the large records in IndexedDB (表・スクリプト) stay per placement.
 */
export const SHARE: readonly string[] = ['memo', 'counter', 'habit', 'links'];

/** 「人前では隠す」 on by default (仕様書 3章). Not derived from `vd`. */
export const PRIV_DEFAULT: readonly string[] = ['memo', 'todo', 'agenda', 'clip', 'chat', 'translate', 'share', 'table', 'script', 'timelog', 'sketch'];

const EXTERNAL: readonly WidgetState[] = ['load', 'stale', 'empty', 'err', 'old'];
/**
 * `states` per kind. 外部の情報 with the 5 states (仕様書 3章「状態」; the prototype has them for weather, GitHub PR, RSS);
 * every other `net: 'data'` kind can show old content, and every kind with `perm` can wait for a permission.
 * (`registry.test.ts` checks that `old` / `perm` follow `net` / `perm`.)
 */
const STATES: Readonly<Record<string, readonly WidgetState[]>> = {
  weather: [...EXTERNAL, 'perm'], github: EXTERNAL, rss: EXTERNAL,
  // P4b: 傘も Open-Meteo から取るので、天気と同じ5つの状態を持つ.
  rain: [...EXTERNAL, 'perm'], today: ['old'],
  sun: ['perm'], alarm: ['perm'], pomo: ['perm'], countdown: ['perm'], habit: ['perm'], agenda: ['perm'], recorder: ['perm'], share: ['perm'], clip: ['perm'],
  // P2d-2: スクリプトの入力「クリップボード」の許可のお願い（プロトタイプ `pq.script`。プロトタイプの META には `p:clipboard` が無い）.
  script: ['perm'],
};

const VISIBLE_ONLY = (every: number | null): Refresh => ({ every, visible: true });
/**
 * `refresh` per kind: clocks tick every second. Weather and 傘 refresh a forecast older than 30 minutes while shown (P4b:
 * Open-Meteo updates its model hourly; the design gives no value). GitHub PR: 10 minutes (P4c: 6 per hour per placement,
 * well within the 60 an hour GitHub allows without a token). Other external data has no interval until its P4 stage.
 */
const REFRESH: Readonly<Record<string, Refresh>> = {
  clock: VISIBLE_ONLY(1), world: VISIBLE_ONLY(1), gantt: VISIBLE_ONLY(60), countdown: VISIBLE_ONLY(60),
  weather: VISIBLE_ONLY(30 * 60), rain: VISIBLE_ONLY(30 * 60), rss: VISIBLE_ONLY(30 * 60), github: VISIBLE_ONLY(10 * 60), today: VISIBLE_ONLY(null),
  // P2a: 残り・経過・勤務時間・今の位置の描き直し（計算は終わる時刻・始めた時刻から。鳴る・終わるは表示に関係なく時刻どおり）.
  pomo: VISIBLE_ONLY(1), stopwatch: VISIBLE_ONLY(0.1), punch: VISIBLE_ONLY(1), timelog: VISIBLE_ONLY(60),
  // P2b: 今日の印・「今日」「明日」は日付で変わる（日が変わったら描き直す）。録音は録音中だけ経過と入力レベルを描き直す（計算は始めた時刻から）.
  month: VISIBLE_ONLY(60), week: VISIBLE_ONLY(60), agenda: VISIBLE_ONLY(60), recorder: VISIBLE_ONLY(0.12),
  // P2c: 日の出・日の入りは「日の入りまで」と今の位置を1分ごとに描き直す（端末の中の計算だけ）.
  sun: VISIBLE_ONLY(60),
  // P2d-1: ミュージックは再生中の位置を1秒ごとに描き直す（位置は始めた時刻から）。スライドショーは表示中だけ1秒ごとに数え、設定の間隔（2〜10秒）で送る.
  music: VISIBLE_ONLY(1), slides: VISIBLE_ONLY(1),
};

/**
 * `run` per kind (p2a-followup.md 1章の表と仕様書の各ウィジェットの説明). Kinds not listed are `none` (受動、`refresh` が
 * あれば表示更新): 時計・世界時計・タイムスケジュール・天気・傘・RSS・GitHub PR・今日は何の日・タイムログ・
 * 打刻（勤務中かどうかは記録から時刻の差で出す）・ハビット（「達成を通知」は押したときの知らせ）・スライドショーなど.
 * カウントダウンは残り日数の描き直しが `refresh`、当日の知らせ（利用者の決定 2026-11-29）が `watch`.
 */
const RUN: Readonly<Partial<Record<string, RunLife>>> = {
  pomo: 'continuous', stopwatch: 'continuous', recorder: 'continuous', music: 'continuous', mixer: 'continuous',
  alarm: 'watch', countdown: 'watch', agenda: 'watch', share: 'watch',
  script: 'request', imgconv: 'request', translate: 'request', chat: 'request',
};

/**
 * `keys` per kind (仕様書 10章「表」, 12章「キー操作」, 4章「数のステッパー」: PageUp/PageDown で10段). Inputs that only use
 * Enter need no entry.
 */
const KEYS: Readonly<Record<string, readonly KeyName[]>> = {
  counter: ['PageUp', 'PageDown'],
  split: ['PageUp', 'PageDown'],
  table: ['Tab', 'Shift+Tab', 'Enter', 'Shift+Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape'],
  script: ['Mod+Enter', 'Tab', 'Shift+Tab', 'Enter', 'Escape', 'Alt+Digit1-9'],
  // P2e: 翻訳は Ctrl/⌘+Enter で訳す、AIチャットは Enter で送り Shift+Enter で改行（変換中は送らない）。どちらも Esc で前面表示を閉じる.
  translate: ['Mod+Enter', 'Escape'],
  chat: ['Enter', 'Shift+Enter', 'Escape'],
};

/** Kinds rendered only when shown (`lazy`). None of the implemented kinds are heavy yet. */
const LAZY: readonly string[] = [];

export function buildRegistry(year: number): Readonly<Record<string, WidgetDef>> {
  const b = base(year);
  const out: Record<string, WidgetDef> = {};
  for (const [id, r] of Object.entries(b)) {
    const m = META[id];
    if (!m) throw new Error('META missing for ' + id);
    const help = WIDGET_HELP[id];
    if (!help) throw new Error('WIDGET_HELP missing for ' + id);
    const flags = m[3].split(' ').filter(Boolean);
    const nf = flags.find(x => x === 'n' || x.startsWith('n:'));
    const def: WidgetDef = {
      id, n: r.n, help, cat: m[0], kw: m[4], s: r.s, min: [m[1], m[2]], max: [4, 3],
      pg: !!r.pg, vd: !!r.vd, multi: flags.includes('m'),
      net: (nf ? (nf === 'n' ? 'data' : nf.slice(2)) : '') as NetKind,
      perm: flags.filter(x => x.startsWith('p:')).map(x => x.slice(2) as Permission),
      f: r.f,
      priv: PRIV_DEFAULT.includes(id),
      share: SHARE.includes(id) && flags.includes('m'),
      states: STATES[id] ?? [],
      keys: KEYS[id] ?? [],
      lazy: LAZY.includes(id),
      run: RUN[id] ?? 'none',
      ...(REFRESH[id] ? { refresh: REFRESH[id] } : {}),
      ...(r.ts ? { ts: r.ts } : {}),
    };
    out[id] = def;
  }
  return out;
}

export const REGISTRY = buildRegistry(new Date().getFullYear());
/** Catalog order (ウィジェットを追加の一覧). */
export const REGISTRY_ORDER: readonly string[] = Object.keys(META);
/** Default board order (prototype `Object.keys(R())`). */
export const DEFAULT_ORDER: readonly string[] = Object.keys(REGISTRY);
export const CATEGORIES: readonly Category[] = ['時間', '予定と記録', '情報', '道具', 'ローカルAI', 'データ表示'];
export const STARTER: readonly string[] = ['clock', 'search', 'weather', 'rain', 'todo', 'links', 'memo'];
/** The kind whose input gets the focus on open (全体設定「開いたら検索欄に入力」, 仕様書 2章). Its first placement is used. */
export const AUTO_FOCUS_KIND = 'search';

export function widgetDef(id: string): WidgetDef {
  const def = REGISTRY[id];
  if (!def) throw new Error('Unknown widget ' + id);
  return def;
}

/** Default of setting `key` of a kind (`kind` is a kind ID, not a placement ID). */
export function fieldDefault(kind: string, key: string): FieldValue | undefined {
  return widgetDef(kind).f.find(f => f.k === key)?.d;
}
