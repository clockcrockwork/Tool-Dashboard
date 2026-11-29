/**
 * スクリプトの実行環境の境界（#16 の最小の取り決め）. 実行環境（sandbox の iframe＋Worker か QuickJS（WASM）か）は #16 で比べて決め、P4 で入れる。
 *
 * **ダッシュボードの中（同じ realm）では利用者のコードを動かさない**: `eval`・`new Function`・ダッシュボードの DOM や保存先に届く Worker を
 * 使わない。プロトタイプは同じページの中でそのまま動かしている（実装ガイド 付録「スクリプトはブラウザの中でそのまま動きます（実行環境の
 * 分離はありません）」）が、本実装では入れない（docs/lgd/deferred.md「スクリプトの実行」）。
 *
 * 取り決め（部品・`status.ts` はこれだけを使う。実エンジンはこの形で差し替える）:
 * - `run(req, on)`: 明示した Run（ボタン・Ctrl/⌘+Enter・Alt+数字）からだけ呼ぶ。`req` は入力の文字・コード・上限・実行 ID。
 *   ログ（`log` `info` `warn` `err` `clear`、開始からの経過 `t`）は `on` で届く。終わりは `done` の Promise（結果・失敗・準備中）。
 * - `stop()`: 強制停止。呼んだあとは何も届けない（届いても `status.ts` が実行 ID で捨てる）。
 * - 上限（設定「実行時間の上限」）は Dashboard の側でも期限（`Scheduler`）で見張り、過ぎたら `stop()` して「時間切れ」にする。
 * - 結果・ログ・経過は保存しない（実装ガイド 6章）。
 *
 * P2 の既定は `PENDING_ENGINE`: コードを実行せず、「スクリプトの実行は準備中です」を返す（成功に見せない。review #9）。
 */
export type ScriptLogKind = 'log' | 'info' | 'warn' | 'err';
export type ScriptLog = Readonly<{ k: ScriptLogKind; x: string; t: number }>;
export type ScriptRequest = Readonly<{ runId: number; code: string; input: string; limitMs: number | null }>;
export type ScriptOutcome =
  /** 戻り値（文字列にしたもの）と種類（`string` `number` `array`…）、経過。`raw` はコピーする文字（値なしは null）. */
  | Readonly<{ k: 'done'; x: string; raw: string | null; ty: string; t: number }>
  /** 例外・書き方の誤り。`ln` はエラーの行（0: 不明）. */
  | Readonly<{ k: 'fail'; x: string; ln: number; syn?: boolean; t: number }>
  /** 実行環境が無い（P2）. */
  | Readonly<{ k: 'unavailable'; x: string }>;
export type ScriptEvent = ScriptLog | Readonly<{ k: 'clear' }>;

export type ScriptRun = Readonly<{ done: Promise<ScriptOutcome>; stop: () => void }>;

export type ScriptEngine = Readonly<{
  /** Shown nowhere; for tests and the report. */
  name: string;
  run: (req: ScriptRequest, on: (e: ScriptEvent) => void) => ScriptRun;
}>;

export const PENDING_TEXT = 'スクリプトの実行は準備中です（コードは実行していません）';

/** P2: no execution environment (#16). Resolves on the next task so the run passes through 「実行中」 like a real one. */
export const PENDING_ENGINE: ScriptEngine = {
  name: 'pending',
  run: () => {
    let stopped = false;
    const done = new Promise<ScriptOutcome>((ok) => {
      setTimeout(() => { if (!stopped) ok({ k: 'unavailable', x: PENDING_TEXT }); }, 0);
    });
    return { done, stop: () => { stopped = true; } };
  },
};

let engine: ScriptEngine = PENDING_ENGINE;

export function scriptEngine(): ScriptEngine {
  return engine;
}
/** Tests and stories (and the real engine in P4). */
export function setScriptEngine(e: ScriptEngine): void {
  engine = e;
}
export function resetScriptEngine(): void {
  engine = PENDING_ENGINE;
}
