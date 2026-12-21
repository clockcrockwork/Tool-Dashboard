/**
 * ローカルAIの共有の状態と操作（翻訳・AIチャット・全体設定で同じもの。仕様書 8章「モデルは1つを複数のウィジェットで共有します」）.
 *
 * - **保存しない**: 状態（未準備・ダウンロード中・読み込み中・使える・失敗）、進み具合、どの配置が生成しているか、準備を待っている操作。
 *   Dashboard ごとのメモリ（`WeakMap`）に持ち、区画・書き出しに出ない。再読み込みで消える。保存するのは全体設定の区分と動かし方
 *   （`d.g.gs.aiModel`・`aiEngine`、実装ガイド 6章 `aiCfg`）だけ。保存済みのモデルの有無は保存先から読む（`engine.stored`）。
 * - **始めるのは明示の操作だけ**（仕様書 8章「ダウンロードは利用者が押したときだけ始めます」）: 帯の「準備する」「読み込む」
 *   「もう一度」、全体設定のボタン、未準備のままの翻訳・送信。ページを開いただけ・置いただけ・表示しただけでは何もしない。
 * - 未準備のまま翻訳・送信したときは、その操作を覚えて（`aiPrepare` の `waiter`）準備を始め、使えるようになったら続けて実行する。
 *   準備できなかったとき（失敗・中止・この版では使えない）は覚えた操作を `drop` で返す。
 * - **生成は同時に1つだけ**（`gen` に生成している配置 ID）。生成を待つ操作は並んで待つ。
 * - 生成の実行 ID・上限・古い結果を捨てるのは各ウィジェット（`translate/status.ts`・`chat/status.ts`。登録の `run: 'request'`）。
 * - 状態は2つの軸（利用者の指摘 2026-11-30）: 実行部分（`aiAvailable`: この版に入っているか、GPU を使えるか）とモデル（`aiPhase`）。
 *   P2 の既定のエンジン（`PENDING_ENGINE`）は `available: false`: 帯は最初から「この版ではローカルAIを使えません」。準備・生成は呼ばず、
 *   押された操作は「この版にはローカルAIの実行部分が入っていないため使えません…」と知らせて終わる（待つ状態を経ない）。
 */
import { reactive } from 'vue';
import type { Dashboard } from '../../app/store/store';
import { NO_ENGINE_TEXT, aiEngine, type AiBackend, type AiChoice, type AiJob, type AiModel, type AiTarget, type GenOutcome, type GenRequest } from './engine';
import { runtimeOf } from '../../app/runtime/runtime';
import { AI_CAUTION, AI_DEFAULTS, AI_GB, AI_IDLE_MS, AI_LABEL, DL_BROKEN, DL_FAIL, OFFLINE_BAND, aiBand, aiDeleteText, backendOf, type AiSt, type Band } from './localai';

export type AiShared = {
  st: AiSt;
  /** ダウンロードの進み具合 0..1 と GB. */
  pct: number;
  got: number;
  total: number;
  /** The model the state is about (`軽量/GPU`). Another model in the settings means 未準備. */
  for: string;
  /** 保存済みのモデル（区分と動かし方の組ごと。保存先から読み直す。保存しない）. */
  have: Record<string, boolean>;
  /** Placement generating now (one at a time). */
  gen: string | null;
  /** 失敗・空き容量の理由. */
  note: string;
  /** The engine's answer whether its GPU way runs here (`AiEngine.gpu`; null: not asked yet or no such question). */
  gpuOk: boolean | null;
  /** 表示テスト（開発用のビルドだけ）: GPU なし・読み込みの失敗. */
  noGpu: boolean;
  simErr: boolean;
  /**
   * 見本（ストーリーとギャラリーだけ。`showAi`）: 実行部分があるものとして帯を描く。描くだけで、操作は実行部分の有無（`aiAvailable`）に従う.
   */
  sample: boolean;
};

/** An operation remembered while the model is prepared (仕様書 8章). */
export type AiWaiter = Readonly<{
  /** Placement ID (one waiter per placement; a new one replaces it). */
  id: string;
  go: () => void;
  drop: (why: 'fail' | 'noengine' | 'cancel' | 'gpu') => void;
}>;

type Hidden = {
  prep: AiJob<unknown> | null;
  prepSeq: number;
  queue: AiWaiter[];
  job: { id: string; stop: () => void } | null;
  /** 「事実と異なることがあります」 was said (once a page load, before the first answer). */
  told: boolean;
};

const states = new WeakMap<Dashboard, AiShared>();
const hidden = new WeakMap<Dashboard, Hidden>();

export function aiOf(d: Dashboard): AiShared {
  let s = states.get(d);
  if (!s) {
    s = reactive<AiShared>({ st: 'idle', pct: 0, got: 0, total: 0, for: '', have: {}, gen: null, note: '', gpuOk: null, noGpu: false, simErr: false, sample: false });
    states.set(d, s);
  }
  return s;
}
function hid(d: Dashboard): Hidden {
  let h = hidden.get(d);
  if (!h) {
    h = { prep: null, prepSeq: 0, queue: [], job: null, told: false };
    hidden.set(d, h);
  }
  return h;
}

/**
 * WebGPU here (prototype `hasGpu`), unless the display test says 「GPUなし」. Once the engine has answered whether its GPU way runs
 * here (`AiEngine.gpu`, read by `aiRefresh`), that answer.
 */
export function hasGpu(d: Dashboard): boolean {
  const s = aiOf(d);
  if (s.noGpu) return false;
  if (s.gpuOk !== null) return s.gpuOk;
  return typeof navigator !== 'undefined' && !!(navigator as Navigator & { gpu?: unknown }).gpu;
}
export const isolated = (): boolean => typeof window !== 'undefined' && !!window.crossOriginIsolated;

/** 実行部分の軸: この版に実行部分が入っているか（静的。押す前から分かる）. */
export const aiAvailable = (): boolean => aiEngine().available;
/** 帯に描く実行部分の有無（見本ではあるものとして描く）. */
const shownEngine = (d: Dashboard): boolean => aiAvailable() || aiOf(d).sample;

/** 生成の上限（ミリ秒）. 今は既定値（`AI_DEFAULTS`）. 利用者の設定にするときは、ここでその配置の設定（`d.cfgOf(id, …)`）を読む. */
export function aiGenLimitMs(d: Dashboard, id: string): number {
  // A future setting of the placement would be read here, e.g. `d.cfgOf(id, 'limit')`; today the default for every placement.
  void d;
  void id;
  return AI_DEFAULTS.genLimitMs;
}

export const aiModelOf = (d: Dashboard): AiModel => d.g.gs.aiModel;
export const aiChoiceOf = (d: Dashboard): AiChoice => d.g.gs.aiEngine;
export function targetOf(d: Dashboard): AiTarget & { usable: boolean } {
  const { backend, usable } = backendOf(aiChoiceOf(d), hasGpu(d));
  return { model: aiModelOf(d), backend, usable };
}
/** What the engine gets (the model and the way of running). */
const engineTarget = (d: Dashboard): AiTarget => { const t = targetOf(d); return { model: t.model, backend: t.backend }; };
const keyOf = (t: { model: AiModel; backend: AiBackend }): string => t.model + '/' + t.backend;

/** The state for the model chosen now (未準備 when the state is about another model). */
export function aiPhase(d: Dashboard): AiSt {
  const s = aiOf(d);
  return s.for === keyOf(targetOf(d)) ? s.st : 'idle';
}
export const aiHave = (d: Dashboard): boolean => !!aiOf(d).have[keyOf(targetOf(d))];
export const aiReady = (d: Dashboard): boolean => aiPhase(d) === 'ready';
/** A generation runs (in any placement). */
export const aiBusy = (d: Dashboard): boolean => aiOf(d).gen !== null;

/** 帯（翻訳・AIチャットで同じ）. While generating it is not shown (仕様書 8章「生成中: 帯は出さず」). */
export function bandOf(d: Dashboard): Band {
  const s = aiOf(d);
  const t = targetOf(d);
  return aiBand({ engine: shownEngine(d), st: aiPhase(d), pct: s.pct, got: s.got, total: s.total, model: t.model, backend: t.backend, have: aiHave(d), usable: t.usable, note: s.note, offline: !d.ui.online && !s.sample });
}

/** Reads whether the chosen model is stored here (no download). Nothing to read without an engine. */
export async function aiRefresh(d: Dashboard): Promise<void> {
  if (!aiAvailable()) return;
  const e = aiEngine();
  if (e.gpu && aiOf(d).gpuOk === null) aiOf(d).gpuOk = await e.gpu().catch(() => false);
  const t = engineTarget(d);
  const k = keyOf(t);
  await e.stored(t).then((v) => { aiOf(d).have[k] = v; }, () => { /* unknown: keep */ });
}

function dropAll(d: Dashboard, why: Parameters<AiWaiter['drop']>[0]): void {
  const h = hid(d);
  const q = h.queue;
  h.queue = [];
  for (const w of q) {
    try { w.drop(why); } catch (err) { console.error(err); }
  }
}

/** Runs waiting operations while the model is ready and nothing generates. */
function pump(d: Dashboard): void {
  const h = hid(d);
  while (aiReady(d) && !aiOf(d).gen && h.queue.length) {
    const w = h.queue.shift();
    if (w) {
      try { w.go(); } catch (err) { console.error(err); }
    }
  }
}

/** Forgets a waiting operation of a placement (止める・新しい会話 while waiting). */
export function aiForget(d: Dashboard, id: string): void {
  const h = hid(d);
  h.queue = h.queue.filter(w => w.id !== id);
}
export const aiWaiting = (d: Dashboard, id: string): boolean => hid(d).queue.some(w => w.id === id);

/**
 * 準備する・読み込む（明示の操作だけ。プロトタイプ `aiPrepare`）. `waiter` は準備のあとに続ける操作（使えるならすぐ続ける）。
 * ダウンロード中・読み込み中なら新しく始めず、操作だけを覚える。GPU を選んで使えない端末では始めない（帯が「CPUに切替」を出す）。
 */
export function aiPrepare(d: Dashboard, waiter?: AiWaiter): void {
  const s = aiOf(d);
  const h = hid(d);
  if (!aiAvailable()) {
    // 実行部分が無い版: 準備も生成も呼ばず、待つ状態を経ずに知らせて終わる.
    d.toast(NO_ENGINE_TEXT, 'info');
    dropAll(d, 'noengine');
    waiter?.drop('noengine');
    return;
  }
  if (waiter) h.queue = [...h.queue.filter(w => w.id !== waiter.id), waiter];
  const st = aiPhase(d);
  if (st === 'ready') { pump(d); return; }
  if (h.prep) return;
  const t = targetOf(d);
  if (!t.usable) { dropAll(d, 'gpu'); return; }
  if (!aiHave(d) && !d.ui.online) {
    // Offline with nothing stored: nothing starts (the band already says so and has no button).
    d.toast(OFFLINE_BAND, 'info');
    dropAll(d, 'fail');
    return;
  }
  const k = keyOf(t);
  const had = aiHave(d);
  const seq = ++h.prepSeq;
  Object.assign(s, { for: k, pct: 0, got: 0, total: 0, note: '' });
  if (import.meta.env.DEV && s.simErr) {
    // 表示テスト「AI: 失敗」（開発用のビルドだけ）: 読み込みに失敗した帯を出す。ダウンロード・読み込みは模擬しない.
    Object.assign(s, { st: 'err' });
    dropAll(d, 'fail');
    return;
  }
  const job = aiEngine().prepare({ model: t.model, backend: t.backend }, (e) => {
    if (h.prepSeq !== seq) return;
    if (e.k === 'dl') Object.assign(s, { st: 'dl', got: e.got, total: e.total, pct: e.total > 0 ? Math.min(1, e.got / e.total) : 0 });
    else s.st = 'load';
  });
  h.prep = job;
  // A reload stops the preparation too (also one started from the settings): the confirmation names it.
  runtimeOf(d).hold('localai', AI_LABEL);
  // Until the engine reports a download or loading, the band stays as it was (no state is pretended).
  job.done.then((o) => {
    if (h.prepSeq !== seq) return;
    h.prep = null;
    runtimeOf(d).release('localai');
    if (o.k === 'ready') {
      Object.assign(s, { st: 'ready', pct: 1 });
      s.have[k] = true;
      idleLater(d);
      pump(d);
      return;
    }
    // The space words are the engine's. Not stored and not yet loading: the download failed (it says so, not 「メモリ不足」;
    // a broken file says that). A failed load keeps the band's words.
    const dlFailed = s.st === 'dl' || (!had && s.st !== 'load');
    Object.assign(s, { note: o.k === 'space' ? o.x : dlFailed ? (o.x === DL_BROKEN ? DL_BROKEN : DL_FAIL) : '', st: o.k === 'space' ? 'space' : 'err' });
    if (o.k !== 'space') console.warn('ローカルAI:', o.x);
    dropAll(d, 'fail');
  }, () => {
    if (h.prepSeq !== seq) return;
    h.prep = null;
    runtimeOf(d).release('localai');
    Object.assign(s, { st: 'err', note: '' });
    dropAll(d, 'fail');
  });
}

/**
 * しばらく使わないときメモリから外す（目安10分、`AI_IDLE_MS`）. 使える状態になったとき・生成が終わったときに期限を置き直す。
 * 生成中・準備中は外さない。外したあとは「AIは停止中です」［読み込む］（保存したファイルは残る）。
 */
function idleLater(d: Dashboard): void {
  runtimeOf(d).sched.at('localai|idle', d.now() + AI_IDLE_MS, () => {
    const s = aiOf(d);
    if (s.st !== 'ready' || s.gen || hid(d).queue.length) { if (s.st === 'ready') idleLater(d); return; }
    aiEngine().unload();
    s.st = 'idle';
  });
}

/** 中止（ダウンロード・読み込み）. Waiting operations are dropped. */
export function aiCancel(d: Dashboard): void {
  const h = hid(d);
  h.prepSeq++;
  runtimeOf(d).release('localai');
  const p = h.prep;
  h.prep = null;
  if (p) { try { p.stop(); } catch { /* gone */ } }
  Object.assign(aiOf(d), { st: 'idle', pct: 0, got: 0, total: 0 });
  dropAll(d, 'cancel');
}

/** The band's button. */
export function bandAct(d: Dashboard): void {
  const a = bandOf(d).act;
  if (a === 'cancel') aiCancel(d);
  else if (a === 'cpu') aiSetEngine(d, 'CPU');
  else if (a === 'retry') { aiOf(d).st = 'idle'; aiPrepare(d); }
  else if (a === 'prepare') aiPrepare(d);
}

// ---------------------------------------------------------------- 生成（同時に1つだけ）

/**
 * Starts a generation for placement `id` (the model must be ready and nothing else generating). The caller keeps the run ID and
 * drops stale tokens and results. Returns null when it cannot start now.
 */
export function aiGenerate(d: Dashboard, id: string, req: GenRequest, on: (text: string) => void): AiJob<GenOutcome> | null {
  const s = aiOf(d);
  if (!aiAvailable() || !aiReady(d) || (s.gen && s.gen !== id)) return null;
  const h = hid(d);
  s.gen = id;
  if (!h.told) {
    // Before the first answer of this page load (実装ガイド「ローカルAI」).
    h.told = true;
    d.toast(AI_CAUTION, 'info');
  }
  runtimeOf(d).sched.cancel('localai|idle');
  const job = aiEngine().generate(req, on);
  const mine = { id, stop: job.stop };
  h.job = mine;
  const end = (): void => {
    if (h.job !== mine) return;
    h.job = null;
    if (s.gen === id) s.gen = null;
    idleLater(d);
    pump(d);
  };
  const done = job.done.then((o) => { end(); return o; }, (e: unknown) => { end(); throw e; });
  return { done, stop: () => { if (h.job === mine) { try { job.stop(); } catch { /* gone */ } end(); } } };
}

/** Stops the generation of placement `id` (if it is the one generating). */
export function aiStopGen(d: Dashboard, id: string): void {
  const h = hid(d);
  const j = h.job;
  if (!j || j.id !== id) return;
  h.job = null;
  try { j.stop(); } catch { /* gone */ }
  if (aiOf(d).gen === id) aiOf(d).gen = null;
  if (aiOf(d).st === 'ready') idleLater(d);
  pump(d);
}

function stopAnyGen(d: Dashboard): void {
  const g = aiOf(d).gen;
  if (g) aiStopGen(d, g);
}

// ---------------------------------------------------------------- 全体設定

/** モデルの区分を変える: 生成と準備を止め、新しい区分は未準備から（プロトタイプ `aiModels.tap`）. */
export function aiSetModel(d: Dashboard, m: AiModel): void {
  if (d.g.gs.aiModel === m) return;
  stopAnyGen(d);
  aiCancel(d);
  d.setG('aiModel', m);
  void aiRefresh(d);
}
/** 動かし方を変える（プロトタイプ `aiEngines.tap`）. */
export function aiSetEngine(d: Dashboard, e: AiChoice): void {
  if (d.g.gs.aiEngine === e) return;
  stopAnyGen(d);
  if (aiOf(d).st === 'ready') aiEngine().unload();
  // The other way of running uses other model files: a download in progress stops too.
  aiCancel(d);
  d.setG('aiEngine', e);
  void aiRefresh(d);
}

/** 全体設定の左のボタン（プロトタイプ `aiMain`）. */
export function aiMain(d: Dashboard): void {
  if (!aiAvailable()) return;
  const st = aiPhase(d);
  if (st === 'ready') {
    stopAnyGen(d);
    aiEngine().unload();
    aiOf(d).st = 'idle';
    d.toast('AIを停止しました', 'info');
  } else if (st === 'dl') aiCancel(d);
  else if (st !== 'load') {
    if (st === 'err' || st === 'space') aiOf(d).st = 'idle';
    aiPrepare(d);
  }
}

export const aiCanDelete = (d: Dashboard): boolean => aiAvailable() && aiHave(d) && !['dl', 'load'].includes(aiPhase(d));

/** 「モデルを削除」（確認ダイアログあり）. */
export function aiDeleteAsk(d: Dashboard): void {
  if (!aiCanDelete(d)) return;
  const t = engineTarget(d);
  const { title, msg } = aiDeleteText(t.model, t.backend);
  d.ui.panel = 'none';
  d.confirm({
    title, msg, two: true, okLabel: '削除する', bad: true,
    onOk: () => {
      stopAnyGen(d);
      aiCancel(d);
      aiEngine().unload();
      void aiEngine().remove(t).then((ok) => {
        if (ok) {
          aiOf(d).have[keyOf(t)] = false;
          d.toast('モデルを削除しました', 'info');
        } else d.toast('モデルを削除できませんでした', 'warn');
      }, () => { d.toast('モデルを削除できませんでした', 'warn'); });
    },
  });
}

/** 表示テスト（開発用のビルドだけ。実装ガイド 付録「確認用の機能」）: 「AI: GPUなし」「AI: 失敗」. */
export function aiSim(d: Dashboard, k: 'noGpu' | 'simErr'): void {
  if (!import.meta.env.DEV) return;
  const s = aiOf(d);
  s[k] = !s[k];
}

/**
 * Stories and the gallery: show a state as is (nothing is downloaded or loaded). `have`: the model counts as stored. `sample`: the band
 * is drawn as if an engine were in this build (the model axis); the actions still follow the real engine.
 */
export function showAi(d: Dashboard, o: Partial<Pick<AiShared, 'st' | 'pct' | 'got' | 'total' | 'note' | 'noGpu' | 'sample'>> & { have?: boolean }): void {
  const s = aiOf(d);
  const { have, ...rest } = o;
  Object.assign(s, rest);
  const k = keyOf(targetOf(d));
  s.for = k;
  if (have !== undefined) s.have[k] = have;
  if (o.st === 'dl' && !o.total) {
    const total = AI_GB[aiModelOf(d)][targetOf(d).backend];
    Object.assign(s, { total, got: (o.pct ?? 0) * total });
  }
}
