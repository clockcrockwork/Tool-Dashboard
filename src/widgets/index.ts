/**
 * Widget implementations. Each entry is lazy so heavy tools load only when placed or opened
 * (実装ガイド 8章「開く速さ」). Widgets without an implementation yet (P2) are absent here;
 * the catalog still lists them (see docs/lgd/development-flow.md).
 */
import { defineAsyncComponent, type Component } from 'vue';
import type { Dashboard, WidgetDataDef } from '../app/store/store';
import type { DialogSpec } from '../app/store/types';
import type { Runner } from '../app/runtime/runtime';
import { alarmRunner } from './alarm/runner';
import { pomoRunner } from './pomo/runner';
import { agendaRunner } from './agenda/runner';
import { countdownRunner } from './countdown/runner';
import { shareRunner } from './share/runner';
import { countdownData } from './countdown/data';
import { todoData } from './todo/data';
import { linksData } from './links/data';
import { memoData } from './memo/data';
import { agendaData } from './agenda/data';
import { alarmData } from './alarm/data';
import { timelogData } from './timelog/data';
import { punchData } from './punch/data';
import { habitData } from './habit/data';
import { counterData } from './counter/data';
import { splitData } from './split/data';
import { taxData } from './tax/data';
import { colorData } from './color/data';
import { clipData } from './clip/data';
import { mixerData } from './mixer/data';
import { shareData } from './share/data';
import { translateData } from './translate/data';
import { chatRunner } from './chat/runner';
import { keepOffConfirm } from './chat/status';
import { rssData } from './rss/data';

export const WIDGETS: Readonly<Record<string, Component>> = {
  clock: defineAsyncComponent(() => import('./clock/ClockWidget.vue')),
  weather: defineAsyncComponent(() => import('./weather/WeatherWidget.vue')),
  rain: defineAsyncComponent(() => import('./rain/RainWidget.vue')),
  search: defineAsyncComponent(() => import('./search/SearchWidget.vue')),
  todo: defineAsyncComponent(() => import('./todo/TodoWidget.vue')),
  links: defineAsyncComponent(() => import('./links/LinksWidget.vue')),
  memo: defineAsyncComponent(() => import('./memo/MemoWidget.vue')),
  // P2a 時間
  world: defineAsyncComponent(() => import('./world/WorldWidget.vue')),
  alarm: defineAsyncComponent(() => import('./alarm/AlarmWidget.vue')),
  pomo: defineAsyncComponent(() => import('./pomo/PomoWidget.vue')),
  stopwatch: defineAsyncComponent(() => import('./stopwatch/StopwatchWidget.vue')),
  countdown: defineAsyncComponent(() => import('./countdown/CountdownWidget.vue')),
  timelog: defineAsyncComponent(() => import('./timelog/TimelogWidget.vue')),
  punch: defineAsyncComponent(() => import('./punch/PunchWidget.vue')),
  gantt: defineAsyncComponent(() => import('./gantt/GanttWidget.vue')),
  // P2b 予定と記録
  agenda: defineAsyncComponent(() => import('./agenda/AgendaWidget.vue')),
  month: defineAsyncComponent(() => import('./month/MonthWidget.vue')),
  week: defineAsyncComponent(() => import('./week/WeekWidget.vue')),
  habit: defineAsyncComponent(() => import('./habit/HabitWidget.vue')),
  counter: defineAsyncComponent(() => import('./counter/CounterWidget.vue')),
  recorder: defineAsyncComponent(() => import('./recorder/RecorderWidget.vue')),
  sketch: defineAsyncComponent(() => import('./sketch/SketchWidget.vue')),
  // P2c 情報. RSS の選んでいるフィード・日の出の現在地は保存しない（各 status.ts の runtime）。どれも記録を持たない.
  sun: defineAsyncComponent(() => import('./sun/SunWidget.vue')),
  today: defineAsyncComponent(() => import('./today/TodayWidget.vue')),
  quote: defineAsyncComponent(() => import('./quote/QuoteWidget.vue')),
  github: defineAsyncComponent(() => import('./github/GithubWidget.vue')),
  rss: defineAsyncComponent(() => import('./rss/RssWidget.vue')),
  // P2d-1 道具（前半・計算）. 電卓の式・単位換算の入力・パスワード生成の長さと文字列は保存しない（各 status.ts の一時状態）.
  calc: defineAsyncComponent(() => import('./calc/CalcWidget.vue')),
  split: defineAsyncComponent(() => import('./split/SplitWidget.vue')),
  tax: defineAsyncComponent(() => import('./tax/TaxWidget.vue')),
  convert: defineAsyncComponent(() => import('./convert/ConvertWidget.vue')),
  pass: defineAsyncComponent(() => import('./pass/PassWidget.vue')),
  color: defineAsyncComponent(() => import('./color/ColorWidget.vue')),
  // P2d-1 道具（前半・その他）. サイコロの出目・スライドの位置は一時状態、ミュージックの再生・環境音の鳴っているかは runtime（保存しない）.
  dice: defineAsyncComponent(() => import('./dice/DiceWidget.vue')),
  clip: defineAsyncComponent(() => import('./clip/ClipWidget.vue')),
  toast: defineAsyncComponent(() => import('./toast/ToastWidget.vue')),
  slides: defineAsyncComponent(() => import('./slides/SlidesWidget.vue')),
  music: defineAsyncComponent(() => import('./music/MusicWidget.vue')),
  mixer: defineAsyncComponent(() => import('./mixer/MixerWidget.vue')),
  // P2d-2 道具（後半）. 表・スクリプト・受け渡しの一覧は非同期の記録の保存先（IndexedDB、`<配置ID>:table` など）。スクリプトの結果・
  // 画像変換の一覧と画像は保存しない（各 status.ts の runtime）.
  table: defineAsyncComponent(() => import('./table/TableWidget.vue')),
  script: defineAsyncComponent(() => import('./script/ScriptWidget.vue')),
  imgconv: defineAsyncComponent(() => import('./imgconv/ImgconvWidget.vue')),
  share: defineAsyncComponent(() => import('./share/ShareWidget.vue')),
  // P2e ローカルAI. 実エンジン（WebLLM / wllama）は P4（`localai/engine.ts`）。P2 は何もダウンロード・生成しない。翻訳の入力と訳文は
  // 保存しない。会話は非同期の記録の保存先 `<配置ID>:chat`（「会話を保存」がオフなら空、生成途中の応答は入れない）.
  translate: defineAsyncComponent(() => import('./translate/TranslateWidget.vue')),
  chat: defineAsyncComponent(() => import('./chat/ChatWidget.vue')),
  // P2f データ表示. 表示部品は `shared/*View.vue`、取り先は設定「データ」（見本・手入力・表、P4a `shared/chart-feed.ts`）。ドーナツの既定は TODO の記録を読むだけ.
  bar: defineAsyncComponent(() => import('./bar/BarWidget.vue')),
  line: defineAsyncComponent(() => import('./line/LineWidget.vue')),
  pie: defineAsyncComponent(() => import('./pie/PieWidget.vue')),
  donut: defineAsyncComponent(() => import('./donut/DonutWidget.vue')),
  heat: defineAsyncComponent(() => import('./heat/HeatWidget.vue')),
  meter: defineAsyncComponent(() => import('./meter/MeterWidget.vue')),
};

/**
 * Full-screen views by kind (仕様書 2章「全画面ウィジェット」 `.fsw`). DashboardRoot renders one per full-screen screen
 * (`layout.fullScreens`), passing the placement ID. Widgets and views receive the placement ID as the `id` prop and
 * read their settings and records through `useWidget(id)`.
 */
export const FULLSCREEN: Readonly<Record<string, Component>> = {
  clock: defineAsyncComponent(() => import('./clock/ClockFullScreen.vue')),
  sketch: defineAsyncComponent(() => import('./sketch/SketchFullScreen.vue')),
};

/**
 * Saved records by kind (区画 `w:<配置ID>` の data; each placement keeps its own record). `agenda` was registered before its widget so
 * that メモから予定への追加 is stored.
 */
export const WIDGET_DATA: Readonly<Record<string, WidgetDataDef<unknown>>> = {
  todo: todoData as WidgetDataDef<unknown>,
  links: linksData as WidgetDataDef<unknown>,
  memo: memoData as WidgetDataDef<unknown>,
  agenda: agendaData as WidgetDataDef<unknown>,
  // P2a 時間. ポモドーロ・ストップウォッチの計測は保存しない（runtime、各 status.ts）。世界時計・タイムスケジュールは記録を持たない。カウントダウンは知らせた日付だけを記録に持つ.
  alarm: alarmData as WidgetDataDef<unknown>,
  // 当日の知らせを出した日付（利用者の決定 2026-11-30「当日一回」）.
  countdown: countdownData as WidgetDataDef<unknown>,
  timelog: timelogData as WidgetDataDef<unknown>,
  punch: punchData as WidgetDataDef<unknown>,
  // P2b 予定と記録. 月間・週間は記録を持たない（週間の点は予定の記録から数える）。録音（音声）は保存しない（実装ガイド 6章、status.ts の runtime）。
  // スケッチの線は区画に入れず、非同期の記録の保存先（IndexedDB、`<配置ID>:strokes`）に置く（sketch/status.ts。書き出しには P3d から入る）.
  habit: habitData as WidgetDataDef<unknown>,
  counter: counterData as WidgetDataDef<unknown>,
  // P2d-1 道具（前半）. 割り勘・税込・税抜は最後の入力、カラーピッカーは最後の色（実装ガイド 6章）。パスワードは覚えない.
  split: splitData as WidgetDataDef<unknown>,
  tax: taxData as WidgetDataDef<unknown>,
  color: colorData as WidgetDataDef<unknown>,
  // クリップボード履歴は保存した文字（最大20件）、環境音ミキサーは音量（実装ガイド 6章の `clips`・`mix`）.
  clip: clipData as WidgetDataDef<unknown>,
  mixer: mixerData as WidgetDataDef<unknown>,
  // P2d-2: 受け渡しは最後に選んだ送り先だけ（一覧は非同期の記録の保存先 `<配置ID>:items`）。表・スクリプトの記録は区画に入れず `<配置ID>:table`・`<配置ID>:scripts`.
  share: shareData as WidgetDataDef<unknown>,
  // P2e: 翻訳は言語の組だけ（入力と訳文は保存しない）。AIチャットの会話は区画に入れず `<配置ID>:chat`（chat/status.ts）.
  translate: translateData as WidgetDataDef<unknown>,
  // P2c 情報. 選んでいる RSS のフィード（利用者の決定 2026-12-04 U4）. 取った内容は保存しない.
  rss: rssData as WidgetDataDef<unknown>,
};

/**
 * Handlers the Dashboard's runtime starts for every placement of these kinds while it runs (`src/app/runtime/runtime.ts`;
 * registry `run`: `watch` / `continuous`). Loaded eagerly (small), independent of whether the view is placed or drawn.
 * Kinds whose run can be computed from a start time (stopwatch) need none.
 */
export const WIDGET_RUNNERS: Readonly<Record<string, Runner>> = {
  // AIチャットの「会話を保存」がオフになったら、閉じていても保存した会話を空にする（レビュー 2026-12-04 #29）.
  chat: chatRunner,
  alarm: alarmRunner,
  pomo: pomoRunner,
  // P2b: 予定の通知（設定「通知」、未配置でも見張る）.
  agenda: agendaRunner,
  // 当日の知らせ（利用者の決定 2026-11-29、docs/lgd/p2a-followup.md 7章）.
  countdown: countdownRunner,
  // 受け渡しの未読の件数と知らせの帯（利用者の決定 2026-11-30）。受信（P4）もここに入る.
  share: shareRunner,
};

/**
 * 設定シートで設定を変える前の確かめ（種類ごと）. 確かめが要るときは `DialogSpec` を返し、シートは「OK」で書く。null ならそのまま書く。
 * 読み込み・元に戻す・別のタブからの変更には出さない（そちらは runner が後始末をする）。
 */
export const WIDGET_CFG_CONFIRM: Readonly<Record<string, (d: Dashboard, id: string, k: string, v: unknown) => Promise<DialogSpec | null>>> = {
  // 「会話を保存」をオフにすると保存した会話（N件）を消す（利用者の決定 2026-12-04 U6）.
  chat: (d, id, k, v) => (k === 'keep' && v === false ? keepOffConfirm(d, id) : Promise.resolve(null)),
};

