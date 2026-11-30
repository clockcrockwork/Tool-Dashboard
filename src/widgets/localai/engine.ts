/**
 * ローカルAI（翻訳・AIチャット）の実エンジンの境界（仕様書 8章、P4: GPU は WebLLM、CPU は wllama）. 実エンジンは P4 で入れる。
 *
 * 取り決め（部品・`status.ts` はこれだけを使う。実エンジンはこの形で差し替える）:
 * - `stored(t)`: そのモデル（区分と動かし方の組。GPU 用と CPU 用で形式が違うため別のファイル）がこの端末に保存されているか。
 *   保存済みかどうかは保存先（Cache Storage・OPFS）から読み、ダッシュボードの記録には持たない。
 * - `prepare(t, on)`: 明示の操作（「準備する」「読み込む」、未準備のままの翻訳・送信）からだけ呼ぶ。保存されていなければ
 *   ダウンロード（進み具合を `on({ k: 'dl', got, total })` で GB 単位）し、読み込む（`on({ k: 'load' })`）。終わりは `done`
 *   （使える・失敗・空き容量が足りない・この版では使えない）。`stop()` で中止（ダウンロードの中止）。
 * - `generate(req, on)`: 明示した Run（「翻訳」・Ctrl/⌘+Enter、送信・Enter・例の依頼・もう一度答えさせる）からだけ呼ぶ。
 *   生成した文字は**それまでの全文**を `on(text)` で届ける（流れるように出す）。終わりは `done`。`stop()` で止める
 *   （呼んだあとは何も届けない。届いても `status.ts` が実行 ID で捨てる）。推論は Web Worker の中（画面の操作を止めない）。
 * - `unload()`: メモリから外す（「停止してメモリを空ける」、しばらく使わないとき）。`remove(t)`: 保存したモデルを消す。
 * - 入力した内容は端末の外に送らない。生成途中の応答・会話保存オフの会話は保存しない（実装ガイド 6章。`chat/status.ts`）。
 *
 * P2 の既定は `PENDING_ENGINE`: **何もダウンロードせず、何も生成しない**。準備も生成も「この版では使えない」（`unavailable`）を返す
 * （ダウンロードや応答を模擬して、実際のダウンロード・AIの答えに見せない。開発フロー 4章「見本・模擬」、review #9）。
 * プロトタイプはダウンロードと読み込みを時間で模擬し、決まった文を流す（実装ガイド 付録）。違いは docs/lgd/deferred.md「P2e」。
 */

export type AiModel = '軽量' | '標準' | '高品質';
/** 全体設定の「動かし方」. 自動は WebGPU があれば GPU、無ければ CPU. */
export type AiChoice = '自動' | 'GPU' | 'CPU';
export type AiBackend = 'GPU' | 'CPU';
export type AiTarget = Readonly<{ model: AiModel; backend: AiBackend }>;

export type PrepareEvent = Readonly<{ k: 'dl'; got: number; total: number }> | Readonly<{ k: 'load' }>;
export type PrepareOutcome =
  | Readonly<{ k: 'ready' }>
  /** 読み込めなかった（メモリ不足など）. */
  | Readonly<{ k: 'fail'; x: string }>
  /** 空き容量が足りない（ダウンロードを始めない。実装ガイド「ローカルAI」）. */
  | Readonly<{ k: 'space'; x: string }>
  /** この版には実エンジンが無い（P2）. */
  | Readonly<{ k: 'unavailable'; x: string }>;

export type ChatTurn = Readonly<{ r: 'u' | 'a'; t: string }>;
export type GenRequest =
  | Readonly<{ runId: number; task: 'translate'; text: string; from: string; to: string; tone: string }>
  | Readonly<{ runId: number; task: 'chat'; turns: readonly ChatTurn[]; len: string }>;
export type GenOutcome =
  | Readonly<{ k: 'done'; x: string }>
  | Readonly<{ k: 'fail'; x: string }>
  | Readonly<{ k: 'unavailable'; x: string }>;

export type AiJob<T> = Readonly<{ done: Promise<T>; stop: () => void }>;

export type AiEngine = Readonly<{
  /** Shown nowhere; for tests and the report. */
  name: string;
  stored: (t: AiTarget) => Promise<boolean>;
  prepare: (t: AiTarget, on: (e: PrepareEvent) => void) => AiJob<PrepareOutcome>;
  generate: (req: GenRequest, on: (text: string) => void) => AiJob<GenOutcome>;
  unload: () => void;
  remove: (t: AiTarget) => Promise<boolean>;
}>;

/** What the P2 engine says (帯・トースト). Never a download, never an answer. */
export const PENDING_TEXT = 'ローカルAIは準備中です（モデルはダウンロードしていません）';

/** Resolves on the next task so a request passes through its waiting state like a real one. */
function later<T>(v: T): AiJob<T> {
  let stopped = false;
  const done = new Promise<T>((ok) => {
    setTimeout(() => { if (!stopped) ok(v); }, 0);
  });
  return { done, stop: () => { stopped = true; } };
}

/** P2: no engine (P4). Downloads nothing, generates nothing, keeps nothing. */
export const PENDING_ENGINE: AiEngine = {
  name: 'pending',
  stored: () => Promise.resolve(false),
  prepare: () => later<PrepareOutcome>({ k: 'unavailable', x: PENDING_TEXT }),
  generate: () => later<GenOutcome>({ k: 'unavailable', x: PENDING_TEXT }),
  unload: () => {},
  remove: () => Promise.resolve(false),
};

let engine: AiEngine = PENDING_ENGINE;

export function aiEngine(): AiEngine {
  return engine;
}
/** Tests and stories (and the real engine in P4). */
export function setAiEngine(e: AiEngine): void {
  engine = e;
}
export function resetAiEngine(): void {
  engine = PENDING_ENGINE;
}
