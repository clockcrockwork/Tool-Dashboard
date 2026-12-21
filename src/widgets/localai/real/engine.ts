/**
 * ローカルAIの実エンジン（P4f、利用者の決定 2026-12-21「WebLLM＋wllama」「Qwen3」「Hugging Face から」「ヘッダーは付けない」）.
 * `../engine.ts` の取り決めの形で、GPU は WebLLM（`gpu.ts`）、CPU は wllama（`cpu.ts`）に渡す。
 *
 * ダウンロードの前に確かめること（保存されていないときだけ。実装ガイド「ローカルAI」）:
 * 1. オフラインなら始めない（「オフラインのためダウンロードできません」）。帯と全体設定は先にボタンを止めて理由を出す（`status.ts`）。
 * 2. 空き容量（`navigator.storage.estimate()`）がモデルの大きさ＋余裕（`SPACE_MARGIN`）に足りなければ始めない（空き容量不足の帯）。
 * 3. 保存の永続化（`navigator.storage.persist()`）を頼む（数百 MB〜数 GB を、ブラウザに勝手に消されにくくする。断られても続ける）。
 *
 * メモリに載せるのは1つだけ（GPU と CPU、区分を変えたら前のものを外す）。入力した内容は端末の外に送らない（取りに行くのはモデルの
 * ファイルだけ）。
 */
import type { AiEngine, AiJob, AiTarget, GenOutcome, GenRequest, PrepareEvent, PrepareOutcome } from '../engine';
import { why, type Driver } from './driver';
import { bytesOf } from './models';
import { promptOf, visibleAnswer } from './prompt';

export type StorageLike = Readonly<{ estimate?: () => Promise<{ quota?: number; usage?: number }>; persist?: () => Promise<boolean>; persisted?: () => Promise<boolean> }>;
export type RealHost = Readonly<{
  gpu: Driver;
  cpu: Driver;
  online: () => boolean;
  storage: StorageLike | null;
  /** A WebGPU adapter with `shader-f16` (the MLC models are f16). Without it the GPU way is not offered (nothing downloaded). */
  gpuUsable: () => Promise<boolean>;
}>;

/** Room kept free besides the model (the browser and the other records need some). */
export const SPACE_MARGIN = 300_000_000;
export const OFFLINE_TEXT = 'オフラインのためダウンロードできません';
export const FULL_TEXT = 'この端末の空き容量が足りません';
export const NO_GPU_TEXT = 'この端末のGPUではこのモデルを動かせません（CPUなら動かせます）';
const FULL = /QuotaExceeded|No space available/i;
const gbText = (b: number): string => (Math.ceil(b / 1e8) / 10).toFixed(1);

export function realAiEngine(host: RealHost): AiEngine {
  let gpuOk: Promise<boolean> | null = null;
  const gpu = (): Promise<boolean> => (gpuOk ??= host.gpuUsable().catch(() => false));
  const driverOf = (t: AiTarget): Driver => (t.backend === 'GPU' ? host.gpu : host.cpu);
  const other = (t: AiTarget): Driver => (t.backend === 'GPU' ? host.cpu : host.gpu);

  /** Before a download: offline, room, persistence. Null: go on. */
  async function before(t: AiTarget): Promise<PrepareOutcome | null> {
    if (!host.online()) return { k: 'fail', x: OFFLINE_TEXT };
    const need = bytesOf(t.model, t.backend) + SPACE_MARGIN;
    try {
      const e = await host.storage?.estimate?.();
      if (e && typeof e.quota === 'number' && typeof e.usage === 'number' && e.quota - e.usage < need) {
        return { k: 'space', x: 'この端末の空き容量が足りません（あと約' + gbText(need - (e.quota - e.usage)) + 'GB必要です）' };
      }
    } catch { /* unknown: try */ }
    try {
      if (!(await host.storage?.persisted?.())) await host.storage?.persist?.();
    } catch { /* refused: the files may be cleared by the browser later; the band then offers 準備する again */ }
    return null;
  }

  const prepare = (t: AiTarget, on: (e: PrepareEvent) => void): AiJob<PrepareOutcome> => {
    const ac = new AbortController();
    const d = driverOf(t);
    const done = (async (): Promise<PrepareOutcome> => {
      // Never download a model this GPU cannot run.
      if (t.backend === 'GPU' && !(await gpu())) return { k: 'fail', x: NO_GPU_TEXT };
      const stored = await d.stored(t.model).catch(() => false);
      if (!stored) {
        const no = await before(t);
        if (no) return no;
      }
      if (ac.signal.aborted) return { k: 'fail', x: '中止しました' };
      // One model in memory at a time.
      if (other(t).loaded()) other(t).unload();
      const r = await d.prepare(t.model, on, ac.signal);
      if (r.k === 'ready') return { k: 'ready' };
      // The browser's own limit can be met while writing although the estimate allowed it (a private window, other sites).
      if (r.k === 'fail' && FULL.test(r.x)) return { k: 'space', x: FULL_TEXT };
      return { k: 'fail', x: r.k === 'stop' ? '中止しました' : r.x };
    })().catch((e: unknown): PrepareOutcome => ({ k: 'fail', x: why(e) }));
    return { done, stop: () => { ac.abort(); } };
  };

  const generate = (req: GenRequest, on: (text: string) => void): AiJob<GenOutcome> => {
    const ac = new AbortController();
    const d = host.gpu.loaded() ? host.gpu : host.cpu;
    let last = '';
    const done = d.generate(promptOf(req), (text) => {
      const v = visibleAnswer(text);
      if (v === last || ac.signal.aborted) return;
      last = v;
      on(v);
    }, ac.signal).then((o): GenOutcome => (o.k === 'done' ? { k: 'done', x: visibleAnswer(o.x).replace(/\s+$/, '') } : o), (e: unknown): GenOutcome => ({ k: 'fail', x: why(e) }));
    return { done, stop: () => { ac.abort(); } };
  };

  return {
    name: 'real',
    available: true,
    stored: t => driverOf(t).stored(t.model),
    prepare,
    generate,
    unload: () => { host.gpu.unload(); host.cpu.unload(); },
    remove: t => driverOf(t).remove(t.model),
    gpu,
  };
}
