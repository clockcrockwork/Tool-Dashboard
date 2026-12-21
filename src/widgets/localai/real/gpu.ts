/**
 * GPU（WebLLM）の動かし方（P4f）. 推論は `gpu-worker.ts` の Web Worker の中。このファイルは文を受け渡すだけで、WebLLM を読み込まない。
 *
 * - 準備: 先に保存済みかを見てから、Worker を作り、モデルの記録（版を固定した URL と SRI、`models.ts`）を渡す。保存済みなら
 *   最初から読み込み中（WebLLM は保存済みでも「Loading」の前に「Start to fetch params」などを出すので、文だけでは決めない）。
 *   保存済みでなければ、WebLLM の進み具合の文が「Fetching」の間はダウンロード中、「Loading」からは読み込み中。
 * - 中止: Worker ごと終わらせる（GPU のメモリも放す）。保存済みでなかったものをダウンロード中に止めたときだけ、途中まで保存したものを
 *   消す（`webllm-cache.ts`）。保存済みのモデルは中止で消さない。
 * - メモリを空ける: Worker ごと終わらせる。生成を止める: Worker に `stop`（モデルは載せたまま）。
 */
import type { AiModel, GenOutcome, PrepareEvent } from '../engine';
import { gb, type Driver, type DriverPrep } from './driver';
import { CONTEXT, MODELS, type GpuModel } from './models';
import type { GpuIn, GpuOut } from './gpu-worker';
import { gpuRemove, gpuStored, type CacheHost } from './webllm-cache';
import type { Prompt } from './prompt';

export type WorkerLike = {
  postMessage: (m: GpuIn) => void;
  terminate: () => void;
  onmessage: ((e: MessageEvent<GpuOut>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
};
export type GpuHost = Readonly<{ worker: () => WorkerLike; caches: CacheHost | null }>;

/** WebLLM's record for the model: the files at a fixed commit, checked by SRI (a mismatch fails). */
export function appConfigOf(m: GpuModel): { model_list: unknown[]; cacheBackend: 'cache' } {
  return {
    model_list: [{
      model: m.url, model_id: m.id, model_lib: m.lib, vram_required_MB: m.vramMB, low_resource_required: true,
      overrides: { context_window_size: CONTEXT }, integrity: { ...m.integrity, onFailure: 'error' },
    }],
    cacheBackend: 'cache',
  };
}

export function gpuDriver(host: GpuHost): Driver {
  let w: WorkerLike | null = null;
  let ready = false;
  let n = 0;
  const kill = (): void => {
    const x = w;
    w = null;
    ready = false;
    try { x?.terminate(); } catch { /* gone */ }
  };

  const prepare = async (model: AiModel, on: (e: PrepareEvent) => void, signal: AbortSignal): Promise<DriverPrep> => {
    const m = MODELS[model].gpu;
    kill();
    // Stored before this preparation: 「中止」 never deletes it, and the band shows loading from the start.
    const had = host.caches ? await gpuStored(host.caches, m).catch(() => false) : false;
    if (signal.aborted) return { k: 'stop' };
    return start(m, had, on, signal);
  };

  const start = (m: GpuModel, had: boolean, on: (e: PrepareEvent) => void, signal: AbortSignal): Promise<DriverPrep> => new Promise((resolve) => {
    let x: WorkerLike;
    try { x = host.worker(); } catch (e) { resolve({ k: 'fail', x: String(e) }); return; }
    w = x;
    let loading = had;
    let over = false;
    const end = (r: DriverPrep): void => { if (over) return; over = true; signal.removeEventListener('abort', abort); resolve(r); };
    const abort = (): void => {
      const wasLoading = loading;
      kill();
      // A download stopped half way is thrown away (never shown as stored); a stopped load keeps the stored files.
      if (!had && !wasLoading && host.caches) void gpuRemove(host.caches, m).catch(() => undefined);
      end({ k: 'stop' });
    };
    signal.addEventListener('abort', abort);
    if (had) on({ k: 'load' });
    x.onmessage = (ev) => {
      if (w !== x) return;
      const r = ev.data;
      if (r.k === 'progress') {
        if (/^Loading/.test(r.text) || (loading && !/^Fetching/.test(r.text))) {
          loading = true;
          on({ k: 'load' });
        } else if (!loading) on({ k: 'dl', got: gb(m.bytes * Math.max(0, Math.min(1, r.p))), total: gb(m.bytes) });
      } else if (r.k === 'loaded') {
        ready = true;
        end({ k: 'ready' });
      } else if (r.k === 'fail') {
        kill();
        end({ k: 'fail', x: r.x });
      }
    };
    x.onerror = (e) => { if (w !== x) return; e.preventDefault(); kill(); end({ k: 'fail', x: e.message || 'Worker error' }); };
    x.postMessage({ k: 'load', id: m.id, appConfig: appConfigOf(m) as unknown as Extract<GpuIn, { k: 'load' }>['appConfig'] });
  });

  const generate = (p: Prompt, on: (text: string) => void, signal: AbortSignal): Promise<GenOutcome> => new Promise((resolve) => {
    const x = w;
    if (!x || !ready) { resolve({ k: 'fail', x: 'モデルが読み込まれていません' }); return; }
    const id = ++n;
    let last = '';
    const prev = x.onmessage;
    const done = (o: GenOutcome): void => { signal.removeEventListener('abort', stop); if (w === x) x.onmessage = prev; resolve(o); };
    const stop = (): void => { x.postMessage({ k: 'stop' }); done({ k: 'done', x: last }); };
    if (signal.aborted) { resolve({ k: 'done', x: '' }); return; }
    signal.addEventListener('abort', stop);
    x.onmessage = (ev) => {
      const r = ev.data;
      if ((r.k !== 'tok' && r.k !== 'end') || r.n !== id) return;
      last = r.text;
      if (r.k === 'tok') { on(r.text); return; }
      done(r.err ? { k: 'fail', x: r.err } : { k: 'done', x: r.text });
    };
    x.postMessage({ k: 'gen', n: id, messages: p.messages.map(mm => ({ role: mm.role, content: mm.content })), max: p.maxTokens, temp: p.temperature });
  });

  return {
    stored: m => (host.caches ? gpuStored(host.caches, MODELS[m].gpu) : Promise.resolve(false)),
    prepare,
    generate,
    loaded: () => ready,
    unload: kill,
    remove: m => (host.caches ? gpuRemove(host.caches, MODELS[m].gpu) : Promise.resolve(false)),
  };
}
