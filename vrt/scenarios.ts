// 再現度テストのシナリオ（状態）定義。
// 操作手順はプロトタイプと本実装で共通のセレクタ（クラス名・aria-label・ボタンの文言）だけで書く。
// 保存データ（seed）は対象に依存しない形で書き、対象ごとの localStorage への変換は lib/targets.ts が行う。
import type { Rect, Scenario, Step, ViewportName } from './lib/types.ts';

/** よく使うセレクタ。本実装もこのクラス名・aria-label にそろえる */
export const SEL = {
  nav: '.nav .nbar',
  navIndex: '.nav button[aria-label^="ウィジェット一覧"]',
  navEdit: '.nav button[aria-label="ウィジェットを編集"]',
  navGlobal: '.nav button[aria-label="全体の設定"]',
  todo: '.w[data-w="todo"]',
  clock: '.w[data-w="clock"]',
  tourCard: '.tcard.open[role="dialog"]',
  menu: '.mnuw.open .mnu',
  menuRemove: '.mnuw.open .mnu [role="menuitem"]:has-text("ボードから外す")',
  sheetGlobal: '.sheet.open[aria-label="全体の設定"]',
  sheetIndex: '.sheet.open[aria-label="ウィジェット一覧"]',
  sheetAdd: '.sheet.open[aria-label="ウィジェットを追加"]',
  sheetWidget: '.sheet.open[aria-label="ウィジェットの設定"]',
  sheetHelp: '.sheet.open[aria-label="操作ヒント"]',
  sheetDevices: '.sheet.open[aria-label="端末をつなぐ"]',
  editBar: '.nav .ebar',
  dialog: '.dlg.open[role="alertdialog"]',
  toast: '.toasts .toast',
  dotClock: '.nav .dot[aria-label="時計"]',
  fullClock: '.fsw[data-w="clock"]',
} as const;

/** 案内を見終えた状態 */
const DONE = { tourDone: true };

const openGlobal: Step[] = [
  { do: 'click', sel: SEL.navGlobal, note: '下部バーの「全体の設定」' },
  { do: 'waitFor', sel: SEL.sheetGlobal },
];

const openMenu: Step[] = [
  { do: 'menu', sel: SEL.todo, note: 'desktop は右クリック、mobile は 0.9 秒長押し（判定は 0.7 秒）' },
  { do: 'waitFor', sel: SEL.menu },
];

const openEdit: Step[] = [
  { do: 'click', sel: SEL.navEdit, note: '下部バーの編集ボタン' },
  { do: 'waitFor', sel: SEL.editBar },
];

/** P5b（利用者の決定 2026-12-23）: スマホの知らせの帯は、上の端から下部バーの上へ動いた。元の場所と新しい場所を塗る（影を含む）. */
const RCV_MOVED = {
  cover: (vp: ViewportName): readonly Rect[] => (vp === 'mobile' ? [[0, 8, 390, 70], [0, 712, 390, 72]] : []),
  coverNote: '知らせの帯の置き場所を下部バーの上に変えた（P5b、利用者の決定 2026-12-23）。場所・積み方・重ならないことは e2e/p5b.spec.ts で確かめる',
};

export const scenarios: Scenario[] = [
  {
    name: 'home-tour',
    title: '初回起動。5手順の案内の1手順目',
    seed: null,
    ready: SEL.tourCard,
  },
  {
    name: 'home',
    title: '案内を見終えたホーム',
    seed: DONE,
  },
  {
    name: 'menu',
    title: 'TODO ウィジェットのその他メニュー',
    seed: DONE,
    steps: openMenu,
    ready: SEL.menu,
    // desktop は1行増えただけで合格ラインに入るので、塗らずに比べる.
    cover: (vp) => (vp === 'mobile' ? [[126, 544, 264, 282], [126, 247, 264, 326]] : []),
    coverNote: 'P5b で「使い方」の1行が増え、mobile の TODO ではメニューが下に入らず、決まりどおり上に出る。元の場所と新しい場所を塗り、後ろのボードを比べる。'
      + '中身と、入らなければ上に出る決まりは単体テスト（overlays.test.ts の widgetMenuItems・menuGeometry）で確かめる',
  },
  {
    name: 'settings',
    title: '全体の設定シート',
    seed: DONE,
    steps: openGlobal,
    ready: SEL.sheetGlobal,
  },
  {
    name: 'index',
    title: 'ウィジェット一覧シート',
    seed: DONE,
    steps: [
      { do: 'click', sel: SEL.navIndex, note: '下部バーの一覧ボタン' },
      { do: 'waitFor', sel: SEL.sheetIndex },
    ],
    ready: SEL.sheetIndex,
  },
  {
    name: 'add',
    title: '「ウィジェットを追加」シート（一覧から）',
    seed: DONE,
    steps: [
      { do: 'click', sel: SEL.navIndex },
      { do: 'waitFor', sel: SEL.sheetIndex },
      { do: 'click', sel: `${SEL.sheetIndex} button:has-text("ウィジェットを追加")` },
      { do: 'waitFor', sel: SEL.sheetAdd },
    ],
    ready: SEL.sheetAdd,
  },
  {
    name: 'edit',
    title: '編集モード',
    seed: DONE,
    steps: openEdit,
    ready: SEL.editBar,
  },
  {
    name: 'widget-settings',
    title: '編集モードで TODO をタップした「ウィジェットの設定」',
    seed: DONE,
    steps: [...openEdit, { do: 'click', sel: SEL.todo, note: '編集モード中の TODO' }, { do: 'waitFor', sel: SEL.sheetWidget }],
    ready: SEL.sheetWidget,
  },
  {
    name: 'help',
    title: '全体の設定 → 操作ヒント',
    seed: DONE,
    steps: [...openGlobal, { do: 'click', sel: `${SEL.sheetGlobal} button:has-text("操作ヒント")` }, { do: 'waitFor', sel: SEL.sheetHelp }],
    ready: SEL.sheetHelp,
  },
  {
    name: 'dialog',
    title: '確認ダイアログ（全体の設定 → 表示テスト → 削除の確認）',
    seed: DONE,
    steps: [
      ...openGlobal,
      { do: 'click', sel: `${SEL.sheetGlobal} button.dsc:has-text("表示テスト")`, note: '折りたたみの節「表示テスト」を開く' },
      { do: 'click', sel: `${SEL.sheetGlobal} button:has-text("削除の確認")`, note: '「このボードを削除しますか？」（シートは閉じる）' },
      { do: 'waitFor', sel: SEL.dialog },
    ],
    ready: SEL.dialog,
  },
  {
    name: 'toast',
    title: '元に戻す付きトースト（その他メニュー → ボードから外す）',
    seed: DONE,
    steps: [...openMenu, { do: 'click', sel: SEL.menuRemove }, { do: 'waitFor', sel: SEL.toast }],
    ready: `${SEL.toast} button`,
  },
  {
    name: 'fullscreen-clock',
    title: '時計を全画面にした画面（seed pgW.clock → 下部バーの「時計」の点で移動）',
    seed: { ...DONE, pgW: { clock: true } },
    steps: [{ do: 'click', sel: SEL.dotClock, note: '全画面ページの点（aria-label="時計"）' }, { do: 'wait', ms: 600 }],
    ready: SEL.fullClock,
  },
];

// ---------------------------------------------------------------- P2a（分類「時間」）

/**
 * P2a の8種だけを「ボード 1」に置いた seed。order にないウィジェットは両対象とも「外す」になる
 * （プロトタイプの sane()・本実装の sanitizeGlobal() とも、order と off があれば order にない種類を off にする）。
 * place は8種とも g0 を明示する（世界時計・打刻などは既定の置き場所が別ボードのため）。
 *
 * desktop（8列×5行）: 1行目 タイムスケジュール(4×1)・世界時計・アラーム / 2行目 ポモドーロ・カウントダウン・
 *   ストップウォッチ(2×2)・打刻(2×2) / 3〜5行目 タイムログ(2×3)。1画面に8種がすべて入る。
 * mobile（2列×5行）: 3ページに分かれる。1ページ目 タイムスケジュール・世界時計・アラーム・ポモドーロ・カウントダウン /
 *   2ページ目 ストップウォッチ・打刻 / 3ページ目 タイムログ。
 */
export const P2A_ORDER = ['gantt', 'world', 'alarm', 'pomo', 'countdown', 'stopwatch', 'punch', 'timelog'] as const;
const P2A_BOARD = {
  ...DONE,
  groups: [{ id: 'g0', n: 'ボード 1' }],
  order: [...P2A_ORDER],
  off: {},
  place: Object.fromEntries(P2A_ORDER.map((id) => [id, 'g0'])),
};

const w = (kind: string): string => `.w[data-w="${kind}"]`;
/** 下部バーのページの点（ボードが複数ページのとき「ボード 1の2」など） */
const dotPage = (n: number): string => `.nav .dot[aria-label="ボード 1の${n}"]`;
/** mobile だけ n ページ目へ移る（点をタップ → スクロールの終わりを待つ） */
const goPageOnMobile = (vp: ViewportName, n: number): Step[] =>
  vp === 'mobile' ? [{ do: 'click', sel: dotPage(n), note: `下部バーの点で ${n} ページ目へ` }, { do: 'wait', ms: 1000, note: 'スムーズスクロールの終わり' }] : [];

const P2A_MOBILE_ONLY = 'desktop は p2a-board の1画面に8種がすべて写るので、mobile の2・3ページ目だけを撮る';

/**
 * 打刻は利用者の決定（2026-11-27、docs/lgd/p2a-followup.md 4章）でセッションと業務の種類に作り直し、プロトタイプと見た目が違う。
 * 打刻が写る画面では、打刻の範囲を両対象とも同じ色で覆い隠して比べる（基準画像もプロトタイプから覆って撮る）。
 * 打刻の新しい見た目は Storybook（PunchWidget）と e2e（e2e/punch.spec.ts）で確かめる。
 * p2a-pomo-settings は打刻がシートの下に隠れているので覆わない（覆うとシートの中身まで塗ってしまう）。
 */
const PUNCH_MASK = [w('punch')];
const PUNCH_MASK_NOTE = '打刻は利用者の決定で作り直したため（p2a-followup.md 4章）、両対象で覆い隠して比べる';

export const p2aScenarios: Scenario[] = [
  {
    name: 'p2a-board',
    title: 'P2a: 時間の8種を1枚のボードに置いた状態（mobile は1ページ目）',
    seed: P2A_BOARD,
    ready: w('gantt'),
    mask: PUNCH_MASK,
    maskNote: PUNCH_MASK_NOTE,
  },
  {
    name: 'p2a-board-2',
    title: 'P2a: 同じボードの2ページ目（mobile。ストップウォッチ・打刻）',
    seed: P2A_BOARD,
    viewports: ['mobile'],
    skipNote: P2A_MOBILE_ONLY,
    steps: (vp) => goPageOnMobile(vp, 2),
    ready: w('stopwatch'),
    mask: PUNCH_MASK,
    maskNote: PUNCH_MASK_NOTE,
  },
  {
    name: 'p2a-board-3',
    title: 'P2a: 同じボードの3ページ目（mobile。タイムログ）',
    seed: P2A_BOARD,
    viewports: ['mobile'],
    skipNote: P2A_MOBILE_ONLY,
    steps: (vp) => goPageOnMobile(vp, 3),
    ready: w('timelog'),
  },
  {
    name: 'p2a-pomo-settings',
    title: 'P2a: 編集モードでポモドーロをタップした「ウィジェットの設定」（集中する時間・完了を通知）',
    seed: P2A_BOARD,
    steps: [...openEdit, { do: 'click', sel: w('pomo'), note: '編集モード中のポモドーロ' }, { do: 'waitFor', sel: SEL.sheetWidget }],
    ready: SEL.sheetWidget,
  },
  {
    name: 'p2a-punch-in',
    title: 'P2a: 打刻で「出勤」し、ストップウォッチをスタートした状態（タイムログにも「出勤」が入る）',
    seed: P2A_BOARD,
    steps: (vp) => [
      ...goPageOnMobile(vp, 2),
      { do: 'click', sel: `${w('punch')} button:has-text("出勤")`, note: '打刻の「出勤」（10:24 に出勤、勤務 0:00:00）' },
      { do: 'click', sel: `${w('stopwatch')} button[aria-label="スタート・ストップ"]`, note: '時刻固定なので 00:00.0 のまま走行中の表示になる' },
      { do: 'mouseAway' },
      { do: 'waitFor', sel: SEL.toast, state: 'detached', timeout: 15000, note: '「出勤 10:24」のトーストが消えるまで待つ（本実装は「元に戻す」付きで 10 秒。プロトタイプは 3 秒）' },
    ],
    ready: (vp) => (vp === 'mobile' ? w('punch') : w('timelog')),
    mask: PUNCH_MASK,
    maskNote: PUNCH_MASK_NOTE,
  },
];

scenarios.push(...p2aScenarios);

// ---------------------------------------------------------------- P2b（分類「予定と記録」）

/**
 * P2b の7種だけを「ボード 1」に置いた seed（作り方は P2A_BOARD と同じ）。
 * place は7種とも g0 を明示する（スケッチの既定は g2、カウンター・録音の既定は g3 のため）。
 * 記録（予定・ハビットの項目・カウンター）は seed せず、両対象の既定の見本のまま撮る。
 *
 * desktop（8列×5行）: 1行目 週間カレンダー(4×1)・予定(2×2)・月間カレンダー(2×2) / 2行目 ハビット(2×1)・カウンター(2×2) /
 *   3〜4行目 録音(2×2)・スケッチ(2×2)。1画面に7種がすべて入る（実際の配置は docs/lgd/vrt.md の表）。
 * mobile（2列×5行）: 3ページに分かれる。1ページ目 週間カレンダー(2×1 に縮む)・予定・月間カレンダー /
 *   2ページ目 ハビット・カウンター・録音 / 3ページ目 スケッチ。
 */
export const P2B_ORDER = ['week', 'agenda', 'month', 'habit', 'counter', 'recorder', 'sketch'] as const;
const P2B_BOARD = {
  ...DONE,
  groups: [{ id: 'g0', n: 'ボード 1' }],
  order: [...P2B_ORDER],
  off: {},
  place: Object.fromEntries(P2B_ORDER.map((id) => [id, 'g0'])),
};

/**
 * スケッチの全画面ページ。線は mobile でもマウス（pointerType mouse）で描く。プロトタイプは `.dash *{touch-action:manipulation}` が
 * 後から当たって全画面の面 `.fsw-surf{touch-action:none}` を打ち消しており、タッチで描くと 16px ほど動いた所でブラウザがパンを始めて
 * pointercancel になり、線が途切れる（2026-11-27 に確認。ウィジェットの中の手書きパッドは style で none なので途切れない）。
 * プロトタイプの不具合を基準にしないため、touch-action に左右されないマウスで描く。
 */
const SKETCH_FULL = '.fsw[data-w="sketch"]';
/**
 * 全画面のスケッチに描く2筆（ページの中心からの px）。何も描かない全画面のスケッチはほぼ無地で、本実装が「準備中です」でも
 * 合格ラインを越えてしまう（2026-11-27 に desktop で SSIM 0.966 を確認）ので、描いた線で比べる。
 * 線分は水平・垂直・45° だけにして、点の座標の丸め方（プロトタイプは小数1桁）で線が揺れないようにする。
 * 幅は mobile（390px）にも入る ±150px、下の帯（ペンの選択）より上に収める。
 */
const SKETCH_STROKE_1: [number, number][] = [
  [-150, -150],
  [-75, -75],
  [0, -150],
  [75, -75],
  [150, -150],
];
const SKETCH_STROKE_2: [number, number][] = [
  [-150, 20],
  [150, 20],
  [50, 120],
  [-150, 120],
];

const P2B_MOBILE_ONLY ='desktop は p2b-board の1画面に7種がすべて写るので、mobile の2・3ページ目だけを撮る';

export const p2bScenarios: Scenario[] = [
  {
    name: 'p2b-board',
    title: 'P2b: 予定と記録の7種を1枚のボードに置いた状態（mobile は1ページ目）',
    seed: P2B_BOARD,
    ready: w('week'),
  },
  {
    name: 'p2b-board-2',
    title: 'P2b: 同じボードの2ページ目（mobile。ハビット・カウンター・録音）',
    seed: P2B_BOARD,
    viewports: ['mobile'],
    skipNote: P2B_MOBILE_ONLY,
    steps: (vp) => goPageOnMobile(vp, 2),
    ready: w('counter'),
  },
  {
    name: 'p2b-board-3',
    title: 'P2b: 同じボードの3ページ目（mobile。スケッチ）',
    seed: P2B_BOARD,
    viewports: ['mobile'],
    skipNote: P2B_MOBILE_ONLY,
    steps: (vp) => goPageOnMobile(vp, 3),
    ready: w('sketch'),
  },
  {
    name: 'p2b-counter-delete',
    title: 'P2b: カウンターの「項目を削除するモード」（各項目に削除ボタン、増減の操作が消える）',
    seed: P2B_BOARD,
    steps: (vp) => [
      ...goPageOnMobile(vp, 2),
      { do: 'click', sel: `${w('counter')} button[aria-label="項目を削除するモード"]`, note: 'カウンター下部の帯のごみ箱' },
      { do: 'waitFor', sel: `${w('counter')} button[aria-label="水 を削除"]`, note: '1件目「水」の削除ボタン' },
      { do: 'mouseAway' },
    ],
    ready: `${w('counter')} button[aria-label="項目を削除するモード"][aria-pressed="true"]`,
  },
  {
    name: 'p2b-habit-settings',
    title: 'P2b: 編集モードでハビットをタップした「ウィジェットの設定」（項目の編集・達成を通知）',
    seed: P2B_BOARD,
    steps: (vp) => [
      ...goPageOnMobile(vp, 2),
      ...openEdit,
      { do: 'click', sel: w('habit'), note: '編集モード中のハビット' },
      { do: 'waitFor', sel: SEL.sheetWidget },
      // mobile のシートは「項目」の一覧が下に隠れるので、「項目を追加」まで送って項目の編集を写す（desktop は最初から全部写る）
      ...(vp === 'mobile'
        ? ([
            { do: 'scrollIntoView', sel: `${SEL.sheetWidget} button:has-text("項目を追加")`, note: 'シートの中を「項目を追加」までスクロール' },
            { do: 'wait', ms: 600, note: 'スクロールの終わり' },
          ] satisfies Step[])
        : []),
    ],
    ready: SEL.sheetWidget,
  },
  {
    name: 'p2b-sketch-full',
    title: 'P2b: スケッチを全画面にしたページに2筆描いた状態（黒・普通の線のジグザグ、オレンジ・太い線の折れ線）',
    seed: { ...P2B_BOARD, pgW: { sketch: true } },
    steps: [
      { do: 'click', sel: '.nav .dot[aria-label="スケッチ"]', note: '全画面ページの点（aria-label="スケッチ"）' },
      { do: 'wait', ms: 1000, note: 'スムーズスクロールの終わり' },
      { do: 'draw', sel: SKETCH_FULL, path: SKETCH_STROKE_1, input: 'mouse', note: '既定のペン（黒・普通の線）でジグザグ。mobile もマウス（SKETCH_FULL の注記）' },
      { do: 'click', sel: `${SKETCH_FULL} button[aria-label="オレンジのペン"]` },
      { do: 'click', sel: `${SKETCH_FULL} button[aria-label="太い線"]` },
      { do: 'draw', sel: SKETCH_FULL, path: SKETCH_STROKE_2, input: 'mouse', note: 'オレンジ・太い線で折れ線' },
      { do: 'mouseAway' },
    ],
    ready: SKETCH_FULL,
  },
];

scenarios.push(...p2bScenarios);

// ---------------------------------------------------------------- P2c（分類「情報」）

/**
 * P2c の5種だけを「ボード 1」に置いた seed（作り方は P2A_BOARD と同じ）。
 * place は5種とも g0 を明示する（GitHub PR・RSS の既定は g1、名言の既定は g3 のため）。
 * 見本（PR・フィード・名言）は seed せず、両対象の既定の見本のまま撮る。
 * 実際の配置は docs/lgd/vrt.md の「P2c のシナリオ」の表。
 */
export const P2C_ORDER = ['sun', 'today', 'quote', 'github', 'rss'] as const;
const P2C_BOARD = {
  ...DONE,
  groups: [{ id: 'g0', n: 'ボード 1' }],
  order: [...P2C_ORDER],
  off: {},
  place: Object.fromEntries(P2C_ORDER.map((id) => [id, 'g0'])),
};

/** 日の出・日の入りの場所の選択メニュー（プロトタイプの `mnOpen({ t: 'sel', src: 'sunloc', al: '場所' })`。選択肢は role="option"） */
const SUN_PLACE_MENU = '.mnuw.open .mnu[role="listbox"][aria-label="場所"]';

const P2C_MOBILE_ONLY = 'desktop は p2c-board の1画面に5種がすべて写るので、mobile の2ページ目だけを撮る';

export const p2cScenarios: Scenario[] = [
  {
    name: 'p2c-board',
    title: 'P2c: 情報の5種を1枚のボードに置いた状態（mobile は1ページ目）',
    seed: P2C_BOARD,
    ready: w('sun'),
  },
  {
    name: 'p2c-board-2',
    title: 'P2c: 同じボードの2ページ目（mobile。RSS）',
    seed: P2C_BOARD,
    viewports: ['mobile'],
    skipNote: P2C_MOBILE_ONLY,
    steps: (vp) => goPageOnMobile(vp, 2),
    ready: w('rss'),
  },
  {
    name: 'p2c-sun-2',
    title: 'P2c: 日の出・日の入りを縦2（2×2）に広げた状態（太陽の弧・昼の長さ・薄明・ゴールデンアワー）',
    seed: { ...P2C_BOARD, sizes: { sun: [2, 2] } },
    ready: w('sun'),
  },
  {
    name: 'p2c-sun-3',
    title: 'P2c: 日の出・日の入りを縦3（2×3）に広げた状態（縦2の内容＋7日間の日の出と日の入り）',
    seed: { ...P2C_BOARD, sizes: { sun: [2, 3] } },
    ready: w('sun'),
  },
  {
    name: 'p2c-rss-feed',
    title: 'P2c: RSS の切替チップで2つ目のフィード「Design」を選んだ状態',
    seed: P2C_BOARD,
    steps: (vp) => [
      ...goPageOnMobile(vp, 2),
      { do: 'click', sel: `${w('rss')} button[aria-pressed]:has-text("Design")`, note: 'フィードの切替チップ（Dev / Design / Tools）' },
      { do: 'waitFor', sel: `${w('rss')} button[aria-pressed="true"]:has-text("Design")` },
      { do: 'mouseAway' },
    ],
    ready: `${w('rss')} button[aria-pressed="true"]:has-text("Design")`,
  },
  {
    name: 'p2c-sun-place',
    title: 'P2c: 日の出・日の入りの場所が「現在地」で許可のお願いが出ている状態から「都市を選ぶ」で開いた場所の選択メニュー',
    seed: { ...P2C_BOARD, cfg: { sun: { loc: '現在地' } } },
    steps: [
      { do: 'waitFor', sel: `${w('sun')} .perm`, note: '「現在地を使いますか？」（位置の許可は未確認のまま）' },
      { do: 'click', sel: `${w('sun')} .perm button:has-text("都市を選ぶ")` },
      { do: 'waitFor', sel: SUN_PLACE_MENU, note: '場所の選択メニュー（mobile は画面の下に寄せて出る）' },
    ],
    ready: `${SUN_PLACE_MENU} [role="option"][aria-selected="true"]:has-text("現在地")`,
  },
];

scenarios.push(...p2cScenarios);

// ---------------------------------------------------------------- P2d-1（分類「道具」の前半）

/**
 * P2d-1 の12種は合わせて 47 マス（desktop 8列×5行 = 40 マスに入らない）なので、6種ずつ2枚のボードに分ける。
 * 2枚は別の seed にする（どちらも「ボード 1」だけ）。1つの seed に g0・g1 の2ボードで入れると、mobile は合わせて5ページ以上になり、
 * 下部バーが点ではなく「1 / 5」の数字表示になる（プロトタイプの showDots は mobile で4ページまで）ので、点で移れなくなるため。
 * place は12種とも g0 を明示する（電卓・割り勘・税込・税抜・カラーピッカーの既定は g1、単位換算・パスワード生成・スライドショー・
 * クリップボードの既定は g2、環境音ミキサー・サイコロ・トースト通知の既定は g3 のため）。
 * 実際の配置は docs/lgd/vrt.md の「P2d-1 のシナリオ」の表。
 */
export const P2D1_ORDER_A = ['calc', 'split', 'tax', 'convert', 'pass', 'color'] as const;
export const P2D1_ORDER_B = ['dice', 'clip', 'toast', 'slides', 'music', 'mixer'] as const;
const p2d1Board = (order: readonly string[], extra: Record<string, unknown> = {}) => ({
  ...DONE,
  groups: [{ id: 'g0', n: 'ボード 1' }],
  order: [...order],
  off: {},
  place: Object.fromEntries(order.map((id) => [id, 'g0'])),
  ...extra,
});
/** ボード A: 計算の道具（電卓・割り勘・税込・税抜・単位換算・パスワード生成・カラーピッカー） */
const P2D1_BOARD_A = p2d1Board(P2D1_ORDER_A);
/**
 * ボード B: サイコロ・クリップボード・トースト通知・スライドショー・ミュージック・環境音ミキサー。
 * スライドショーは設定「自動再生」の既定がオンで、4 秒ごとに次のスライドへ送る（tick の回数で数えるので時刻固定でも進む）。
 * 撮るたびに写るスライドが変わらないよう、seed の cfg で自動再生をオフにした「止まった状態」で撮る
 * （右下のボタンは「スライドを自動再生」＝再生の印になる）。
 */
const P2D1_BOARD_B = p2d1Board(P2D1_ORDER_B, { cfg: { slides: { auto: false } } });

/**
 * パスワード生成は起動のたびに crypto.getRandomValues で 16 文字を作る（プロトタイプの gen()）。Math.random と違って
 * 撮影の仕組みで種を固定しておらず、本実装と同じ文字列にする方法も無いので、生成した文字列の欄（output）だけを覆う。
 * 長さのスライダー・数字／記号のチェック・再生成のボタンは比べる。
 */
const PASS_MASK = [`${w('pass')} output`];
const PASS_MASK_NOTE = 'パスワード生成の文字列は crypto.getRandomValues の乱数で毎回変わり、両対象で同じにできないため、文字列の欄（output）だけを覆う';

const P2D1_MOBILE_ONLY = 'desktop はボードの1画面に6種がすべて写るので、mobile の2・3ページ目だけを撮る';

export const p2d1Scenarios: Scenario[] = [
  {
    name: 'p2d1-board-a',
    title: 'P2d-1: 電卓・割り勘・税込・税抜・単位換算・パスワード生成・カラーピッカーを置いたボード（mobile は1ページ目）',
    seed: P2D1_BOARD_A,
    ready: w('calc'),
    mask: PASS_MASK,
    maskNote: PASS_MASK_NOTE,
  },
  {
    name: 'p2d1-board-a-2',
    title: 'P2d-1: ボード A の2ページ目（mobile。税込・税抜・単位換算）',
    seed: P2D1_BOARD_A,
    viewports: ['mobile'],
    skipNote: P2D1_MOBILE_ONLY,
    steps: (vp) => goPageOnMobile(vp, 2),
    ready: w('tax'),
    mask: PASS_MASK,
    maskNote: PASS_MASK_NOTE,
  },
  {
    name: 'p2d1-board-a-3',
    title: 'P2d-1: ボード A の3ページ目（mobile。パスワード生成・カラーピッカー）',
    seed: P2D1_BOARD_A,
    viewports: ['mobile'],
    skipNote: P2D1_MOBILE_ONLY,
    steps: (vp) => goPageOnMobile(vp, 3),
    ready: w('color'),
    mask: PASS_MASK,
    maskNote: PASS_MASK_NOTE,
  },
  {
    name: 'p2d1-board-b',
    title: 'P2d-1: サイコロ・クリップボード・トースト通知・スライドショー・ミュージック・環境音ミキサーを置いたボード（mobile は1ページ目）',
    seed: P2D1_BOARD_B,
    ready: w('clip'),
  },
  {
    name: 'p2d1-board-b-2',
    title: 'P2d-1: ボード B の2ページ目（mobile）',
    seed: P2D1_BOARD_B,
    viewports: ['mobile'],
    skipNote: P2D1_MOBILE_ONLY,
    steps: (vp) => goPageOnMobile(vp, 2),
    ready: w('slides'),
  },
  {
    name: 'p2d1-board-b-3',
    title: 'P2d-1: ボード B の3ページ目（mobile）',
    seed: P2D1_BOARD_B,
    viewports: ['mobile'],
    skipNote: P2D1_MOBILE_ONLY,
    steps: (vp) => goPageOnMobile(vp, 3),
    ready: w('mixer'),
  },
  {
    name: 'p2d1-calc',
    title: 'P2d-1: 電卓で 1280 ÷ 3 = を押した状態（426.6666667。10 桁に丸めて 11 文字まで）',
    seed: P2D1_BOARD_A,
    steps: [
      ...['1', '2', '8', '0', '割る', '3', 'イコール'].map(
        (k): Step => ({ do: 'click', sel: `${w('calc')} button[aria-label="${k}"]`, note: `キー「${k}」` }),
      ),
      { do: 'mouseAway' },
    ],
    ready: `${w('calc')} :text("426.6666667")`,
    mask: PASS_MASK,
    maskNote: PASS_MASK_NOTE,
  },
  {
    name: 'p2d1-split-host',
    title: 'P2d-1: 割り勘の端数の扱いを「幹事が払う」にして、人数を 4 → 3 人に減らした状態（1人 4,200 円、幹事は 4,400 円）',
    seed: { ...P2D1_BOARD_A, cfg: { split: { mode: '幹事が払う' } } },
    steps: [
      { do: 'click', sel: `${w('split')} button[aria-label="人数を減らす"]`, note: '1回だけ（押し続けると 0.5 秒後から連続で減る）' },
      { do: 'waitFor', sel: `${w('split')} :text("幹事は4,400円")` },
      { do: 'mouseAway' },
    ],
    ready: `${w('split')} :text("幹事は4,400円")`,
    mask: PASS_MASK,
    maskNote: PASS_MASK_NOTE,
  },
  {
    name: 'p2d1-tax-dir',
    title: 'P2d-1: 税込・税抜の計算の向きを「税抜 → 税込」に替え、税率 8% を選んだ状態（1,980 円 → 税込 2,138 円）',
    seed: P2D1_BOARD_A,
    steps: (vp) => [
      ...goPageOnMobile(vp, 2),
      { do: 'click', sel: `${w('tax')} button[aria-pressed]:has-text("税抜 → 税込")`, note: '計算の向きの切替（既定は「税込 → 税抜」）' },
      { do: 'click', sel: `${w('tax')} button[aria-pressed]:has-text("8%")`, note: '下の帯の税率（既定は 10%）' },
      { do: 'waitFor', sel: `${w('tax')} button[aria-pressed="true"]:has-text("税抜 → 税込")` },
      { do: 'mouseAway' },
    ],
    ready: `${w('tax')} button[aria-pressed="true"]:has-text("8%")`,
    mask: PASS_MASK,
    maskNote: PASS_MASK_NOTE,
  },
];

scenarios.push(...p2d1Scenarios);


// ---------------------------------------------------------------- P2d-2（分類「道具」の後半）

/**
 * P2d-2 の4種（表 3×3・スクリプト 3×3・画像変換 2×2・受け渡し 2×3 = 28 マス）を1枚のボード（g0）に置く。既定の置き場所は
 * 表・スクリプト・画像変換が g2、受け渡しが g0 なので、place は4種とも g0 を明示する。実際の配置は docs/lgd/vrt.md の「P2d-2 のシナリオ」。
 */
export const P2D2_ORDER = ['table', 'script', 'imgconv', 'share'] as const;
const P2D2_BOARD = p2d1Board(P2D2_ORDER);

/**
 * 受け渡しの最初の一覧は空（利用者の決定 2026-11-30）で、プロトタイプには見本の2行がある。受け渡しの一覧が写って合格ラインを割る画面だけ、
 * 一覧の範囲（`.scr`。行と空の表示が入る）を両対象とも覆う。desktop のボードの画面（一覧が小さく写る）は覆わずに合格する（vrt-results.md）。
 */
const SHARE_LIST_MASK = [`${w('share')} .scr`];
const SHARE_LIST_NOTE = '受け渡しの最初の一覧は利用者の決定（2026-11-30）で空。プロトタイプの見本の2行と比べられないので、一覧の範囲だけを覆う';
const P2D2_MOBILE_ONLY = 'desktop は p2d2-board の1画面に4種がすべて写るので、mobile の2・3ページ目だけを撮る';
/** 全体の設定 → 表示テスト（開発用のビルドだけ。プロトタイプは常に出る）→ 受け渡しの受信の模擬. シートは押すと閉じる. */
const recvTest = (label: string): Step[] => [
  ...openGlobal,
  { do: 'click', sel: `${SEL.sheetGlobal} button.dsc:has-text("表示テスト")`, note: '折りたたみの節「表示テスト」を開く' },
  { do: 'click', sel: `${SEL.sheetGlobal} button:has-text("${label}")`, note: `「${label}」（受け渡しに見本が届く。シートは閉じる）` },
  { do: 'waitFor', sel: SEL.sheetGlobal, state: 'detached' },
  { do: 'wait', ms: 600, note: 'シートが閉じる動き' },
];

export const p2d2Scenarios: Scenario[] = [
  {
    name: 'p2d2-board',
    title: 'P2d-2: 表・スクリプト・画像変換・受け渡しを置いたボード（mobile は1ページ目: 表・画像変換）',
    seed: P2D2_BOARD,
    ready: `${w('imgconv')} button:has-text("見本で試す")`,
  },
  {
    name: 'p2d2-board-2',
    title: 'P2d-2: 同じボードの2ページ目（mobile。スクリプト）',
    seed: P2D2_BOARD,
    viewports: ['mobile'],
    skipNote: P2D2_MOBILE_ONLY,
    steps: (vp) => goPageOnMobile(vp, 2),
    ready: `${w('script')} button[aria-label="実行"]`,
  },
  {
    name: 'p2d2-board-3',
    title: 'P2d-2: 同じボードの3ページ目（mobile。受け渡し）',
    seed: P2D2_BOARD,
    viewports: ['mobile'],
    skipNote: P2D2_MOBILE_ONLY,
    steps: (vp) => goPageOnMobile(vp, 3),
    ready: `${w('share')} .tgts`,
    mask: SHARE_LIST_MASK,
    maskNote: SHARE_LIST_NOTE,
  },
  {
    name: 'p2d2-table-edit',
    title: 'P2d-2: 表のセル B2 を「30」に書き換え、「下に行を追加」で3行目に空の行を足した状態（選んだ行と列の塗り、新しいセルにフォーカス）',
    seed: P2D2_BOARD,
    steps: [
      { do: 'click', sel: `${w('table')} input[aria-label="B2"]`, note: 'セル B2（りんごの数量「3」）' },
      { do: 'press', key: 'End' },
      { do: 'press', key: '0', note: '「3」→「30」' },
      { do: 'click', sel: `${w('table')} button[aria-label="下に行を追加"]`, note: '選んでいる行（2行目）の下に空の行' },
      { do: 'waitFor', sel: `${w('table')} input[data-cell="4-0"]` },
      { do: 'mouseAway' },
    ],
    ready: `${w('table')} input[data-cell="4-0"]`,
  },
  {
    name: 'p2d2-table-more',
    title: 'P2d-2: 表の帯の右端「…」で開いたその他メニュー',
    seed: P2D2_BOARD,
    viewports: ['desktop'],
    skipNote: 'mobile は帯の低い優先度のボタンがメニューの先頭に移る（共通の仕組み）。desktop だけで比べる',
    steps: [
      { do: 'click', sel: `${w('table')} button.more[aria-label="その他の操作"]` },
      { do: 'waitFor', sel: SEL.menu },
    ],
    ready: SEL.menu,
    cover: () => [[465, 20, 276, 445]],
    coverNote: 'メニューの中身を P5b で変えた（「使い方」を足し、表の低い優先度のボタンの名前に今の値を出し、保存も幅 560px 以下で「…」に入れた）。'
      + 'メニューの範囲を塗り、後ろのボードを比べる。中身は単体テスト（overlays.test.ts）と e2e（e2e/p5b.spec.ts）で確かめる',
  },
  {
    name: 'p2d2-script-noin',
    title: 'P2d-2: スクリプト「大文字に」（入力は選んだ文字）を、何も選ばずに ▶ で実行した状態（入力を取得できませんでした・手入力にする）',
    seed: P2D2_BOARD,
    steps: (vp) => [
      ...goPageOnMobile(vp, 2),
      { do: 'click', sel: `${w('script')} button[aria-label="実行"]`, note: 'コードは実行しない（入力が取れないので実行の前で止まる）' },
      { do: 'waitFor', sel: `${w('script')} .jlg.err[role="alert"]` },
      { do: 'mouseAway' },
    ],
    ready: `${w('script')} .jlg.err[role="alert"]`,
  },
  {
    name: 'p2d2-script-edit',
    title: 'P2d-2: スクリプトの切替チップで「URLを分解」（入力は手入力）を選び、「名前とショートカット」を開いた状態',
    seed: P2D2_BOARD,
    steps: (vp) => [
      ...goPageOnMobile(vp, 2),
      { do: 'click', sel: `${w('script')} .tgts button:has-text("URLを分解")` },
      { do: 'click', sel: `${w('script')} button[aria-label="名前とショートカット"]` },
      { do: 'waitFor', sel: `${w('script')} input[aria-label="スクリプトの名前"]` },
      { do: 'mouseAway' },
    ],
    ready: `${w('script')} textarea.jman`,
  },
  {
    name: 'p2d2-imgconv-sample',
    title: 'P2d-2: 画像変換の「見本で試す」（プロトタイプ専用。開発用のビルドだけ）で4件を変換し終えた状態（集計・ファイル行・失敗の行の「選び直す」）',
    seed: P2D2_BOARD,
    steps: [
      { do: 'click', sel: `${w('imgconv')} button:has-text("見本で試す")`, note: '時間で模擬した4件（約6秒で終わる）' },
      { do: 'waitFor', sel: `${w('imgconv')} :text("4件・失敗1")`, timeout: 20000 },
      { do: 'mouseAway' },
    ],
    ready: `${w('imgconv')} :text("4件・失敗1")`,
  },
  {
    name: 'p2d2-imgconv-side',
    title: 'P2d-2: 画像変換を 4×2 に広げ（左に形式・品質・長辺の設定、行にサムネイルと出力の寸法）、形式を PNG（品質は無効）にして見本で試した状態',
    seed: { ...P2D2_BOARD, sizes: { imgconv: [4, 2] }, cfg: { imgconv: { fmt: 'PNG' } } },
    viewports: ['desktop'],
    skipNote: 'mobile は 4×2 が2列に縮み、左の設定が出ない（横3以上の判定は保存した大きさではなく今の割り当て）。desktop だけで比べる',
    steps: [
      { do: 'click', sel: `${w('imgconv')} button:has-text("見本で試す")` },
      { do: 'waitFor', sel: `${w('imgconv')} :text("4件・失敗1")`, timeout: 20000 },
      { do: 'mouseAway' },
    ],
    ready: `${w('imgconv')} :text("4件・失敗1")`,
  },
  {
    name: 'p2d2-share-request',
    title: 'P2d-2: 表示テスト「受信: 近くの端末」で受け取りの確認が届いた状態（desktop は受け渡しの中のカード、mobile は1ページ目の知らせの帯）',
    seed: P2D2_BOARD,
    steps: recvTest('受信: 近くの端末'),
    ready: (vp) => (vp === 'mobile' ? '.rcv.open' : `${w('share')} .sreq`),
    ...RCV_MOVED,
  },
  {
    name: 'p2d2-share-notice',
    title: 'P2d-2: 表示テスト「受信: 文」で文が届いた状態（受け渡しが見えていない mobile の1ページ目に知らせの帯「iPhoneから文：…」）',
    seed: P2D2_BOARD,
    viewports: ['mobile'],
    skipNote: 'desktop は受け渡しが見えているので帯を出さず、行が塗られて 2.6 秒で既読になる（撮る時刻で変わる）ため撮らない',
    steps: recvTest('受信: 文'),
    ready: '.rcv.open',
    ...RCV_MOVED,
  },
  {
    name: 'p2d2-share-devices',
    title: 'P2d-2: 受け渡しの帯の「2台とつながっています」（本実装はペアリング前の「未接続」）から開いた「端末をつなぐ」シート',
    seed: P2D2_BOARD,
    steps: (vp) => [
      ...goPageOnMobile(vp, 3),
      { do: 'click', sel: `${w('share')} button:has-text("2台とつながっています"), ${w('share')} button:has-text("未接続")` },
      { do: 'waitFor', sel: SEL.sheetDevices },
    ],
    ready: SEL.sheetDevices,
    mask: (vp) => [SEL.sheetDevices, ...(vp === 'mobile' ? SHARE_LIST_MASK : [])],
    maskNote: '端末をつなぐの中身は P4g で本物になった（プロトタイプは乱数の QR・コードと見本の4台、本実装は中継サーバーを入れたときだけ作る本物のコードと、ペアリングした端末だけの一覧。撮影では0台で、近くの端末は「準備中」の文）。'
      + '一覧の高さが違うと下の行がすべてずれ、行ごとに覆っても行の間の隙間が合わないため、シート全体を覆い、開いたシートの位置と大きさ、後ろのボードを比べる。'
      + 'シートの中身は Storybook（Sheets の「端末をつなぐ」）と e2e（e2e/share-net.spec.ts）で確かめる。mobile は受け渡しの一覧（利用者の決定で空）がシートの上に写るので、その範囲も覆う',
  },
];

scenarios.push(...p2d2Scenarios);


// ---------------------------------------------------------------- P2e（分類「ローカルAI」）

/**
 * P2e の2種（翻訳 2×2・AIチャット 2×3 = 10 マス）を1枚のボード（g0）に置く。既定の置き場所は2種とも g2 なので place を明示する。
 * mobile も1ページに収まる（翻訳が1〜2行目、AIチャットが3〜5行目）。実際の配置は docs/lgd/vrt.md の「P2e のシナリオ」。
 * **ダウンロード・読み込み・生成の画面は撮らない**: プロトタイプは時間と乱数で模擬して見本の文を流す。本実装は押すまで何も取りに行かない
 * （P4f の実エンジン。撮影では押さない）。P2 の版の帯は「この版ではローカルAIを使えません」で、合格ラインを割る mobile の画面だけ
 * 帯（`.ais`）を両対象とも覆った（基準画像も覆って撮った）。P4f から帯はプロトタイプと同じ「端末内で動くAIです。初回のみ約…GB［準備する］」
 * （撮影のブラウザには GPU のアダプタが無く、本実装は CPU の大きさ「約1.1GB」）だが、覆いはそのまま残す（基準画像を撮り直さない）。
 */
const AI_BAND_MASK = (vp: ViewportName): string[] => (vp === 'mobile' ? [`${w('translate')} .ais`, `${w('chat')} .ais`] : []);
const AI_BAND_NOTE = 'P2 の版の帯（「この版ではローカルAIを使えません」）は比べられなかったので、合格ラインを割った mobile だけ帯を覆った（利用者の指摘 2026-11-30）。P4f から帯はプロトタイプと同じ文だが、基準画像に合わせて覆いを残す';
/**
 * The settings' ローカルAI section (P4f): the real engine names the model and the source (「Qwen3 1.7B・約1.1GB。…」「Hugging Face から」)
 * and, in the headless browser (WebGPU without an adapter), runs on the CPU with its longer note, so the section is longer than
 * the prototype's and what follows moves down. Where that breaks the line (desktop), the open section and what follows it are
 * covered on both targets.
 */
const AI_SETTINGS_MASK = (vp: ViewportName): string[] => (vp === 'desktop' ? [`${SEL.sheetGlobal} .dsh:has(> .dsc[aria-expanded="true"]) ~ *`] : []);
const AI_SETTINGS_NOTE = 'P4f の実エンジンはモデル名と取得先を出し、撮影のブラウザ（GPU のアダプタなし）では CPU の長い説明になって節が長くなるため、合格ラインを割る desktop だけ開いた節の中身とその下を覆う';
export const P2E_ORDER = ['translate', 'chat'] as const;
const P2E_BOARD = p2d1Board(P2E_ORDER);
const widgetSettings = (kind: string): Step[] => [
  ...openEdit,
  { do: 'click', sel: w(kind), note: '編集中にウィジェットをタップ' },
  { do: 'waitFor', sel: SEL.sheetWidget },
];

export const p2eScenarios: Scenario[] = [
  {
    name: 'p2e-board',
    title: 'P2e: 翻訳・AIチャットを置いたボード（AIの帯「端末内で動くAIです。初回のみ約1.0GB」と「準備する」、チャットの例の依頼3つ）',
    seed: P2E_BOARD,
    ready: `${w('chat')} .sugg .chip`,
    mask: AI_BAND_MASK,
    maskNote: AI_BAND_NOTE,
  },
  {
    name: 'p2e-translate-swap',
    title: 'P2e: 翻訳の「言語を入れ替える」（自動 → 英語 が 英語 → 日本語 に。訳文が無いので入力はそのまま）',
    seed: P2E_BOARD,
    steps: [
      { do: 'click', sel: `${w('translate')} button[aria-label="言語を入れ替える"]` },
      { do: 'mouseAway' },
    ],
    ready: `${w('translate')} .lrow`,
    mask: AI_BAND_MASK,
    maskNote: AI_BAND_NOTE,
  },
  {
    name: 'p2e-chat-tool',
    title: 'P2e: AIチャットの定型の依頼「要約」を押した状態（入力欄の先頭に「次の文章を要約して：」、入力欄が2行分に伸びる）',
    seed: P2E_BOARD,
    steps: [
      { do: 'click', sel: `${w('chat')} .ab button.abb:has-text("要約")`, note: '入力欄にフォーカスを移さない（前面表示にならない）' },
      { do: 'mouseAway' },
    ],
    ready: `${w('chat')} .cin textarea`,
    mask: AI_BAND_MASK,
    maskNote: AI_BAND_NOTE,
  },
  {
    name: 'p2e-translate-big',
    title: 'P2e: 翻訳の「大きく表示」（前面表示。入力と訳文が左右に並ぶ）',
    seed: P2E_BOARD,
    steps: [
      { do: 'click', sel: `${w('translate')} button[aria-label="大きく表示"]` },
      { do: 'waitFor', sel: `${w('translate')} button[aria-label="元の大きさに戻す"]` },
      { do: 'wait', ms: 600, note: '前面表示の動き' },
      { do: 'mouseAway' },
    ],
    ready: `${w('translate')} button[aria-label="元の大きさに戻す"]`,
  },
  {
    name: 'p2e-chat-front',
    title: 'P2e: スマホで AIチャットの入力欄に触れた状態（設定「スマホで入力時に前面表示」の既定がオン。定型ボタンも出る）',
    seed: P2E_BOARD,
    viewports: ['mobile'],
    skipNote: 'desktop は幅 720px 以上なので、入力欄に触れても前面表示にならない（p2e-translate-big で前面表示を比べる）',
    steps: [
      { do: 'click', sel: `${w('chat')} .cin textarea` },
      { do: 'waitFor', sel: `${w('chat')} button[aria-label="元の大きさに戻す"]` },
      { do: 'wait', ms: 600, note: '前面表示の動き' },
    ],
    ready: `${w('chat')} button[aria-label="元の大きさに戻す"]`,
  },
  {
    name: 'p2e-translate-settings',
    title: 'P2e: 編集中に翻訳をタップした「ウィジェットの設定」（文体・補助ボタンを表示・スマホで入力時に前面表示）',
    seed: P2E_BOARD,
    steps: widgetSettings('translate'),
    ready: SEL.sheetWidget,
  },
  {
    name: 'p2e-chat-settings',
    title: 'P2e: 編集中に AIチャットをタップした「ウィジェットの設定」（応答の長さ・会話を保存・定型ボタンを表示・スマホで入力時に前面表示）',
    seed: P2E_BOARD,
    steps: widgetSettings('chat'),
    ready: SEL.sheetWidget,
  },
  {
    name: 'p2e-settings-ai',
    title: 'P2e: 全体の設定の「ローカルAI」の節（状態「未準備・標準・…」、モデル、動かし方、「準備する（約1.0GB）」、削除は押せない）',
    seed: { ...P2E_BOARD, dsO: { look: false, layout: false, ai: true } },
    steps: openGlobal,
    // The size follows the way of running (P4f): the app asks WebGPU for an adapter with shader-f16, which the headless
    // browser does not have, so it shows the CPU's 「約1.1GB」 where the prototype (WebGPU present = GPU) shows 「約1.0GB」.
    ready: `${SEL.sheetGlobal} button:has-text("準備する（約")`,
    mask: AI_SETTINGS_MASK,
    maskNote: AI_SETTINGS_NOTE,
  },
];

scenarios.push(...p2eScenarios);

export function selectScenarios(opts: { scenarios?: string[]; viewports?: ViewportName[] }): Scenario[] {
  const want = opts.scenarios?.length ? new Set(opts.scenarios) : null;
  return scenarios.filter((s) => !want || want.has(s.name));
}

// ---------------------------------------------------------------- P2f（分類「データ表示」）

/**
 * P2f の6種（棒・ヒートマップ・折れ線・円・ドーナツ・メーター）だけを「ボード 1」に置いた seed。どれも見本の値で、設定・記録を持たない。
 * ドーナツは TODO の記録（済み/全部）を読むので、TODO を並び順に入れて未配置（off）にし、両対象とも既定の TODO の見本を読ませる。
 * 棒グラフの「今日」は固定の時刻（2026-11-19 木）で木曜の棒。実際の配置は docs/lgd/vrt.md の「P2f のシナリオ」。
 */
export const P2F_ORDER = ['bar', 'heat', 'line', 'pie', 'donut', 'meter'] as const;
const P2F_BOARD = p2d1Board([...P2F_ORDER, 'todo'], { off: { todo: true } });
const P2F_MOBILE_ONLY = 'desktop は p2f-board の1画面に6種がすべて写るので、mobile の続きのページだけを撮る';
/** メーターの行（利用者の決定 2026-12-04 U7 で「設定の保存先」の行を足し、ストレージの行を「大きな記録」にした。プロトタイプは3行）. */
const METER_MASK = ['.w[data-w="meter"] .in'];
const METER_MASK_NOTE = 'メーターは利用者の決定（2026-12-04 U7）で「設定の保存先」の行を足して4行にしたため、行の範囲を両対象で覆い隠して比べる';

export const p2fScenarios: Scenario[] = [
  {
    name: 'p2f-board',
    title: 'P2f: データ表示の6種を1枚のボードに置いた状態（mobile は1ページ目）',
    seed: P2F_BOARD,
    ready: w('bar'),
    mask: METER_MASK,
    maskNote: METER_MASK_NOTE,
  },
  {
    name: 'p2f-board-2',
    title: 'P2f: 同じボードの2ページ目（mobile）',
    seed: P2F_BOARD,
    viewports: ['mobile'],
    skipNote: P2F_MOBILE_ONLY,
    steps: (vp) => goPageOnMobile(vp, 2),
    ready: w('meter'),
    mask: METER_MASK,
    maskNote: METER_MASK_NOTE,
  },
];

scenarios.push(...p2fScenarios);
