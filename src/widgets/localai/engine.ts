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
 * - **準備中に「止める」を押したとき**（レビュー 2026-12-04 #29）: `prepare` の `stop()` は段階で意味が変わる。
 *   ダウンロード中（`dl`）なら**ダウンロードを中止**し、途中まで落としたファイルは消す（次は最初から。半端なファイルを保存済みに
 *   見せない。`stored(t)` は false のまま）。読み込み中（`load`）なら**読み込みだけを止め**、保存済みのファイルは残す（次は読み込み
 *   からやり直せる。メモリに載せかけた分は放す）。どちらも `done` は中止として終わり（P4 で `PrepareOutcome` に中止の `stop` を足す）、失敗の文は出さない。
 *   生成の `stop()` はモデルをメモリに残す（続けて使える）。メモリを空けるのは `unload()` だけ。
 * - 入力した内容は端末の外に送らない。生成途中の応答・会話保存オフの会話は保存しない（実装ガイド 6章。`chat/status.ts`）。
 *
 * - `available`: この版に実行部分（エンジン）が入っているか。**状態の軸が2つある**（利用者の指摘 2026-11-30）: 実行部分の軸（入っている／
 *   この版には無い／この端末の GPU では動かせない）と、モデルの軸（未ダウンロード・ダウンロード中・読み込み中・停止中（保存済み）・使える・
 *   失敗・空き容量不足）。実行部分が無いことは、押す前から（待つ状態を経ずに）分かる静的な事実として持つ。
 *
 * P2 の既定は `PENDING_ENGINE`（`available: false`）: **何もダウンロードせず、何も生成しない**。`status.ts` は `available` を見て準備も生成も
 * 呼ばない（ダウンロードや応答を模擬して、実際のダウンロード・AIの答えに見せない。開発フロー 4章「見本・模擬」、review #9）。
 * プロトタイプはダウンロードと読み込みを時間で模擬し、決まった文を流す（実装ガイド 付録）。違いは docs/lgd/deferred.md「P2e」。
 */
import { shallowRef } from 'vue';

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

export type ChatTurn = Readonly<{ r: 'u' | 'a'; t: string }>;
export type GenRequest =
  | Readonly<{ runId: number; task: 'translate'; text: string; from: string; to: string; tone: string }>
  | Readonly<{ runId: number; task: 'chat'; turns: readonly ChatTurn[]; len: string }>;
export type GenOutcome =
  | Readonly<{ k: 'done'; x: string }>
  | Readonly<{ k: 'fail'; x: string }>;

export type AiJob<T> = Readonly<{ done: Promise<T>; stop: () => void }>;

export type AiEngine = Readonly<{
  /** Shown nowhere; for tests and the report. */
  name: string;
  /** この版に実行部分が入っているか（静的。P2 の `PENDING_ENGINE` は false、P4 の実エンジンは true）. */
  available: boolean;
  stored: (t: AiTarget) => Promise<boolean>;
  prepare: (t: AiTarget, on: (e: PrepareEvent) => void) => AiJob<PrepareOutcome>;
  generate: (req: GenRequest, on: (text: string) => void) => AiJob<GenOutcome>;
  unload: () => void;
  remove: (t: AiTarget) => Promise<boolean>;
  /**
   * Whether the GPU way can run here (P4f: a WebGPU adapter with `shader-f16`, which the models need). Asked before anything is
   * downloaded, so 「自動」 picks the CPU and 「GPU」 says it cannot (instead of downloading the model and failing to load it).
   * No network. Left out (tests, the pending engine): WebGPU being there is enough.
   */
  gpu?: () => Promise<boolean>;
}>;

/** 翻訳・送信などを押したときの知らせ（実行部分が無い版）. Never a download, never an answer. */
export const NO_ENGINE_TEXT = 'この版にはローカルAIの実行部分が入っていないため使えません（モデルはダウンロードしていません）';

/** Never called by `status.ts` (it checks `available`); answers a failure if called anyway. */
function refused<T>(v: T): AiJob<T> {
  return { done: Promise.resolve(v), stop: () => {} };
}

/** P2: no engine in this build (P4). Downloads nothing, generates nothing, keeps nothing. */
export const PENDING_ENGINE: AiEngine = {
  name: 'pending',
  available: false,
  stored: () => Promise.resolve(false),
  prepare: () => refused<PrepareOutcome>({ k: 'fail', x: NO_ENGINE_TEXT }),
  generate: () => refused<GenOutcome>({ k: 'fail', x: NO_ENGINE_TEXT }),
  unload: () => {},
  remove: () => Promise.resolve(false),
};

/** Reactive, so a view follows an engine set later (tests, and the real engine in P4). */
const current = shallowRef<AiEngine>(PENDING_ENGINE);

export function aiEngine(): AiEngine {
  return current.value;
}
/** Tests and stories (and the real engine in P4). */
export function setAiEngine(e: AiEngine): void {
  current.value = e;
}
export function resetAiEngine(): void {
  current.value = PENDING_ENGINE;
}
