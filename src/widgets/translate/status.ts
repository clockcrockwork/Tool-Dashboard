/**
 * 翻訳の一時状態・実行状態・操作（部品とテストで同じもの）. 登録の `run: 'request'`（要求実行、`RequestPhase`）.
 *
 * - 入力した文章（プロトタイプ `trIn`）は保存しない一時状態（`tempState`。部品が作り直されても同じ配置なら残り、再読み込みで
 *   プロトタイプの初期の文に戻る）。訳文は実行状態（`runtimeOf(d)`）にだけ持ち、保存しない（生成途中の訳文も）。
 * - **Run は明示の操作だけ**（「翻訳」・Ctrl/⌘+Enter）。入力のたびに自動では訳さない（仕様書 8章）。表示・配置・mount で動かさない。
 * - 実行 ID: Run のたびに `runtimeOf(d).set` で新しい ID を取り、状態の `run` に持つ。止める・やり直しのあとに届いた文・結果は捨てる。
 * - 未準備なら操作を覚えて準備を始め（`localai/status.ts` の `aiPrepare`）、使えるようになったら続けて訳す。準備できなければ何も訳さない。
 * - 上限は Dashboard の `Scheduler` の期限（`<配置ID>|limit`、`aiGenLimitMs`）。過ぎたら止め、それまでの訳文を残す。
 * - P2 の版には実行部分が無い（`localai/engine.ts`）ので、「翻訳」は待つ状態を経ずに段階 `noengine` になり、「この版にはローカルAIの
 *   実行部分が入っていないため使えません…」と知らせる。訳文は出ない（見本の訳文を流さない）。
 */
import type { Dashboard } from '../../app/store/store';
import { runtimeOf, type RequestPhase } from '../../app/runtime/runtime';
import { copyText } from '../../app/store/copy';
import { tempState } from '../shared/temp-state';
import { clipDevice } from '../clip/device';
import { sendFromWidget } from '../share/status';
import { appendToMemo } from '../memo/append';
import { AI_LABEL } from '../localai/localai';
import { aiAvailable, aiForget, aiGenLimitMs, aiGenerate, aiOf, aiPrepare, aiStopGen } from '../localai/status';
import { NO_ENGINE_TEXT } from '../localai/engine';
import type { TranslateData } from './data';
import { TR_IN_MAX, TR_SAMPLE_IN, swap, trSource } from './translate';

/** 入力した文章（保存しない）. */
export const trInput = tempState<string>(() => TR_SAMPLE_IN);

/** 段階: 待機・`RequestPhase`（`fail` 生成の失敗・準備の失敗、`cancel` 止めた、`limit` 上限）・この版に実行部分が無い（P2）. */
export type TrPhase = 'idle' | RequestPhase | 'noengine';
export type TrRunState = Readonly<{
  phase: TrPhase;
  /** Run ID of this run (0: none). */
  run: number;
  /** 訳文（生成中はそれまでの文）. Not saved. */
  out: string;
  /** Waiting for the model to be ready (the run is remembered). */
  wait: boolean;
  /** What a reload stops while `phase: 'run'` (`runtimeOf(d).busy()`). */
  label: string;
}>;

const IDLE: TrRunState = { phase: 'idle', run: 0, out: '', wait: false, label: AI_LABEL };

export function trRunOf(d: Dashboard, id: string): TrRunState {
  return runtimeOf(d).state<TrRunState>(id, IDLE);
}
function setRun(d: Dashboard, id: string, s: TrRunState): number {
  return runtimeOf(d).set(id, s);
}
function patch(d: Dashboard, id: string, run: number, o: Partial<TrRunState>): boolean {
  const cur = trRunOf(d, id);
  if (cur.run !== run) return false;
  setRun(d, id, { ...cur, ...o });
  return true;
}
const pairOf = (d: Dashboard, id: string): TranslateData => d.dataOf<TranslateData>(id);
/** This placement is generating now (the button says 「止める」). */
export const trGenerating = (d: Dashboard, id: string): boolean => trRunOf(d, id).phase === 'run' && aiOf(d).gen === id;

function end(d: Dashboard, id: string, run: number, o: Partial<TrRunState>): void {
  runtimeOf(d).sched.cancel(id + '|limit');
  patch(d, id, run, { wait: false, ...o });
}

function start(d: Dashboard, id: string, rid: number, text: string): void {
  if (trRunOf(d, id).run !== rid) return;
  const p = pairOf(d, id);
  const tone = String(d.cfgOf(id, 'tone') ?? '自然');
  patch(d, id, rid, { wait: false, out: '' });
  const job = aiGenerate(d, id, { runId: rid, task: 'translate', text, from: p.from, to: p.to, tone }, (t) => {
    const cur = trRunOf(d, id);
    if (cur.run !== rid || cur.phase !== 'run') return;
    patch(d, id, rid, { out: t });
  });
  if (!job) { end(d, id, rid, { phase: 'fail' }); return; }
  const t0 = d.now();
  runtimeOf(d).sched.at(id + '|limit', t0 + aiGenLimitMs(d, id), () => {
    const cur = trRunOf(d, id);
    if (cur.run !== rid || cur.phase !== 'run') return;
    aiStopGen(d, id);
    end(d, id, rid, { phase: 'limit' });
  });
  job.done.then((o) => {
    const cur = trRunOf(d, id);
    if (cur.run !== rid || cur.phase !== 'run') return;
    if (o.k === 'done') end(d, id, rid, { phase: 'done', out: o.x });
    else { end(d, id, rid, { phase: 'fail' }); d.toast('翻訳できませんでした', 'warn'); }
  }, () => {
    if (trRunOf(d, id).run !== rid) return;
    end(d, id, rid, { phase: 'fail' });
    d.toast('翻訳できませんでした', 'warn');
  });
}

/**
 * 翻訳（プロトタイプ `trRun`）. 入力が空なら何もしない。別の配置が生成している間は始めない（生成は同時に1つだけ）。
 * 未準備なら準備を始め、使えるようになったら続けて訳す。Returns the run ID (0: not started).
 */
export function trRun(d: Dashboard, id: string): number {
  const text = trSource(trInput.get(d, id));
  const ai = aiOf(d);
  if (!text || ai.gen) return 0;
  if (!aiAvailable()) {
    setRun(d, id, { ...trRunOf(d, id), phase: 'noengine', wait: false, run: 0 });
    d.toast(NO_ENGINE_TEXT, 'info');
    return 0;
  }
  const rid = setRun(d, id, { ...IDLE, phase: 'run', wait: true, out: '' });
  setRun(d, id, { ...trRunOf(d, id), run: rid });
  aiPrepare(d, {
    id,
    go: () => { start(d, id, rid, text); },
    drop: (why) => {
      const cur = trRunOf(d, id);
      if (cur.run !== rid || cur.phase !== 'run') return;
      end(d, id, rid, { phase: why === 'noengine' ? 'noengine' : why === 'cancel' ? 'cancel' : 'fail' });
    },
  });
  return rid;
}

/** 止める（生成中・準備を待っている間）. それまでの訳文は残す（プロトタイプ `aiStop`）. */
export function trStop(d: Dashboard, id: string): void {
  const cur = trRunOf(d, id);
  if (cur.phase !== 'run') return;
  aiForget(d, id);
  aiStopGen(d, id);
  runtimeOf(d).sched.cancel(id + '|limit');
  setRun(d, id, { ...cur, phase: 'cancel', wait: false, run: 0 });
}

/** 「翻訳」/「止める」（プロトタイプ `trGo`）. */
export function trGo(d: Dashboard, id: string): void {
  if (trGenerating(d, id)) trStop(d, id);
  else trRun(d, id);
}

export function setInput(d: Dashboard, id: string, v: string): void {
  trInput.set(d, id, v);
}
function setOut(d: Dashboard, id: string, out: string): void {
  const cur = trRunOf(d, id);
  setRun(d, id, { ...cur, out });
}

export function setPair(d: Dashboard, id: string, o: Partial<TranslateData>): void {
  d.setData<TranslateData>(id, { ...pairOf(d, id), ...o });
}

/** 入れ替え（プロトタイプ `trSwap`）. 生成中なら止めてから入れ替える. */
export function trSwap(d: Dashboard, id: string): void {
  if (trRunOf(d, id).phase === 'run') trStop(d, id);
  const s = swap(pairOf(d, id), trInput.get(d, id), trRunOf(d, id).out);
  setPair(d, id, { from: s.from, to: s.to });
  trInput.set(d, id, s.input);
  setOut(d, id, s.out);
}

/** 入力を消す（入力と訳文）. */
export function trClear(d: Dashboard, id: string): void {
  trInput.set(d, id, '');
  setOut(d, id, '');
}

/** 貼り付け（プロトタイプ `trPaste`: クリップボードの文を入力に入れ、訳文を消す）. */
export async function trPaste(d: Dashboard, id: string): Promise<void> {
  let t = '';
  try { t = await clipDevice().read(); } catch { t = ''; }
  if (!t) { d.toast('クリップボードを読み取れません', 'warn'); return; }
  trInput.set(d, id, t.slice(0, TR_IN_MAX));
  setOut(d, id, '');
}

const outOf = (d: Dashboard, id: string): string => trRunOf(d, id).out;

export function trCopy(d: Dashboard, id: string): void {
  const o = outOf(d, id);
  if (o) void copyText(d, o, '訳文をコピーしました');
}
/** 訳文を別の端末へ送る（受け渡しを通す。P2 は送らずに「未送信」で残す）. */
export function trSend(d: Dashboard, id: string): void {
  const o = outOf(d, id);
  if (o) void sendFromWidget(d, o);
}
/** 訳文をメモに送る。`to`: the memo to add to (`MEMO_ID` when not given; the widget asks which with `choosePlacement`). */
export function trToMemo(d: Dashboard, id: string, to?: string): void {
  const o = outOf(d, id);
  if (o) appendToMemo(d, o, to);
}

/** Stories, the gallery and tests: show a run state as is (nothing is generated). */
export function showTr(d: Dashboard, id: string, s: Partial<TrRunState>, input?: string): void {
  setRun(d, id, { ...IDLE, ...s });
  if (input !== undefined) trInput.set(d, id, input);
}
