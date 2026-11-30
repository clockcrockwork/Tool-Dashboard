/**
 * ローカルAIの帯と全体設定の文（仕様書 8章「状態」「モデルの区分」「動かし方の選択」）. プロトタイプ `aiView`・`aiStatusLine`・
 * `aiModelNote`・`aiEngineNote`・`aiMainLabel` の計算（Main.dc.html `renderVals()`）を移したもの。純粋な計算だけ。
 *
 * 状態は2つの軸（利用者の指摘 2026-11-30）:
 * - 実行部分の軸 `engine`: 入っている／この版には無い（P2。P4 で入る）／GPU を選んだがこの端末では動かせない（`usable: false`、「CPUに切替」）。
 * - モデルの軸 `AiSt`: 未ダウンロード（`idle`・保存なし）・ダウンロード中・読み込み中・停止中（`idle`・保存済み）・使える・読み込み失敗・空き容量不足。
 * 実行部分が無い版では、帯は最初から「この版ではローカルAIを使えません」（ボタンなし）。プロトタイプの「端末内で動くAIです。初回のみ約1.0GB
 * ［準備する］」は、起こりえないダウンロードを勧めることになるので出さない（docs/lgd/deferred.md「P2e」）。モデルの軸の文はプロトタイプのまま
 * （実エンジンが入る P4 でそのまま使う）。
 */
import type { AiBackend, AiChoice, AiModel } from './engine';

/** モデルの軸: 未ダウンロード・停止中（idle。保存済みかは `have`）、ダウンロード中、読み込み中、使える、読み込み失敗、空き容量が足りない. */
export type AiSt = 'idle' | 'dl' | 'load' | 'ready' | 'err' | 'space';

export const AI_MODELS: readonly AiModel[] = ['軽量', '標準', '高品質'];
export const AI_CHOICES: readonly AiChoice[] = ['自動', 'GPU', 'CPU'];
/** 目安の容量（GB）. 具体的なモデル名と容量は P4 で決める（仕様書 8章）. */
export const AI_GB: Readonly<Record<AiModel, number>> = { 軽量: 0.4, 標準: 1.0, 高品質: 2.2 };
const MODEL_NOTE: Readonly<Record<AiModel, string>> = {
  軽量: '速く動きますが、長い文章や難しい質問は苦手です。',
  標準: '翻訳と短い相談に向いた大きさです。',
  高品質: '答えは丁寧になりますが、性能の高い端末が必要です。',
};

export const isModel = (v: unknown): v is AiModel => AI_MODELS.includes(v as AiModel);
export const isChoice = (v: unknown): v is AiChoice => AI_CHOICES.includes(v as AiChoice);
export const gbOf = (m: AiModel): string => AI_GB[m].toFixed(1);

/** 自動は GPU があれば GPU、無ければ CPU。GPU を選んで使えない端末では `usable: false`（黙って切り替えない）. */
export function backendOf(choice: AiChoice, hasGpu: boolean): { backend: AiBackend; usable: boolean } {
  const backend: AiBackend = choice === '自動' ? (hasGpu ? 'GPU' : 'CPU') : choice;
  return { backend, usable: !(backend === 'GPU' && !hasGpu) };
}

export type BandAct = 'cancel' | 'retry' | 'cpu' | 'prepare' | null;
export type Band = Readonly<{ cls: '' | 'show'; spin: boolean; bar: boolean; pct: string; text: string; btn: string; btnCls: '' | 'pri'; act: BandAct }>;

export type BandIn = Readonly<{
  /** 実行部分の軸: この版に実行部分が入っているか. */
  engine: boolean;
  st: AiSt; pct: number; got: number; total: number; model: AiModel; have: boolean; usable: boolean;
  /** 空き容量が足りないときの文（エンジンの文）. */
  note?: string;
}>;

const HIDDEN: Band = { cls: '', spin: false, bar: false, pct: '0', text: '', btn: '', btnCls: '', act: null };
/** 帯: 実行部分が無い版（最初から。ボタンなし）. */
export const NO_ENGINE_BAND = 'この版ではローカルAIを使えません';
/** 全体設定「状態」: 実行部分が無い版. */
export const NO_ENGINE_WORD = 'この版では使えません';

/** ウィジェット上部の帯（翻訳・AIチャットで同じ。状態を共有している）. */
export function aiBand(i: BandIn): Band {
  if (!i.engine) return { ...HIDDEN, cls: 'show', text: NO_ENGINE_BAND };
  const gb = gbOf(i.model);
  if (i.st === 'dl') {
    const total = i.total > 0 ? i.total : AI_GB[i.model];
    return { cls: 'show', spin: false, bar: true, pct: i.pct.toFixed(3), text: 'モデルを保存中 ' + String(Math.round(i.pct * 100)) + '%（' + i.got.toFixed(1) + ' / ' + total.toFixed(1) + 'GB）', btn: '中止', btnCls: '', act: 'cancel' };
  }
  if (i.st === 'load') return { ...HIDDEN, cls: 'show', spin: true, text: 'AIを読み込み中…' };
  if (i.st === 'err') return { ...HIDDEN, cls: 'show', text: '読み込めませんでした。メモリ不足の可能性があります', btn: 'もう一度', btnCls: 'pri', act: 'retry' };
  if (i.st === 'space') return { ...HIDDEN, cls: 'show', text: i.note || '空き容量が足りません', btn: 'もう一度', btnCls: 'pri', act: 'retry' };
  if (!i.usable) return { ...HIDDEN, cls: 'show', text: 'この端末ではGPUで動かせません', btn: 'CPUに切替', btnCls: 'pri', act: 'cpu' };
  if (i.st !== 'ready') return { ...HIDDEN, cls: 'show', text: i.have ? 'AIは停止中です' : '端末内で動くAIです。初回のみ約' + gb + 'GB', btn: i.have ? '読み込む' : '準備する', btnCls: 'pri', act: 'prepare' };
  return HIDDEN;
}

const ST_WORD: Partial<Record<AiSt, string>> = { dl: 'ダウンロード中', load: '読み込み中', ready: '使用できます', err: '読み込み失敗', space: '空き容量不足' };

/** 全体設定「状態」の行: 「未準備・標準・GPU（WebLLM）」、実行部分が無い版は「この版では使えません・標準・GPU（WebLLM）」. */
export function aiStatusLine(engine: boolean, st: AiSt, have: boolean, model: AiModel, backend: AiBackend): string {
  return (!engine ? NO_ENGINE_WORD : ST_WORD[st] ?? (have ? '停止中' : '未準備')) + '・' + model + '・' + (backend === 'GPU' ? 'GPU（WebLLM）' : 'CPU（wllama）');
}

export function aiModelNote(model: AiModel, have: boolean): string {
  return '約' + gbOf(model) + 'GB。' + MODEL_NOTE[model] + (have ? '保存済み。' : '');
}

export function aiEngineNote(choice: AiChoice, hasGpu: boolean, isolated: boolean): string {
  const { backend, usable } = backendOf(choice, hasGpu);
  if (!usable) return 'この端末ではGPUを使えません';
  if (backend === 'GPU') return 'GPUで動かします（WebLLM）。速く、端末の負担も小さめです。';
  return 'CPUで動かします（wllama）。' + (hasGpu ? '' : 'この端末ではGPUが使えないためです。') + (isolated ? '複数のスレッドで動きます。' : '単一スレッドで動くため遅くなります。');
}

/** 全体設定の左のボタン（「準備する（約1.0GB）」「読み込む」「ダウンロードを中止」「停止してメモリを空ける」）. */
export function aiMainLabel(st: AiSt, have: boolean, model: AiModel): string {
  if (st === 'ready') return '停止してメモリを空ける';
  if (st === 'dl') return 'ダウンロードを中止';
  return have ? '読み込む' : '準備する（約' + gbOf(model) + 'GB）';
}

/** 「モデルを削除」の確認（プロトタイプ `dlg: 'aidel'`）. */
export function aiDeleteText(model: AiModel): { title: string; msg: string } {
  return { title: '保存したモデルを削除しますか？', msg: '約' + gbOf(model) + 'GBの空きができます。次にAIを使うときは、もう一度ダウンロードが必要です。' };
}

/**
 * ローカルAIの既定値. 生成の上限（要求実行の「上限は期限」）はデザインに値が無いので 2分に決めた（docs/lgd/deferred.md「P2e」）。
 * 読むのは `status.ts` の `aiGenLimitMs(d, id)` だけ（利用者の設定にするときは、そこでウィジェットの設定を読む）.
 */
export const AI_DEFAULTS = { genLimitMs: 120_000 } as const;
/** 実行中の一覧（再読み込みの確認）の名前（プロトタイプ `updGo` の「ローカルAI」）. */
export const AI_LABEL = 'ローカルAI';
