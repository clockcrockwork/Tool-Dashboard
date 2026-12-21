/**
 * CPU（wllama）の動かし方（P4f）. wllama は推論を自分の Web Worker の中でする。ライブラリ（約 200KB）と実行部分（wasm、約 10MB）は
 * 必要になったとき（保存済みかを見る・準備する）にだけ読み込む。
 *
 * - 保存先は wllama の OPFS（`CacheManager`）。保存済み = 版を固定した URL のファイルが、決めた大きさ（`models.ts` の `bytes`）で
 *   そろっている（**整合性**。大きさの違うものは壊れたものとして消し、もう一度ダウンロードする）。
 * - 準備: 保存されていなければダウンロード（`signal` で中止すると途中まで保存したものを消す）、そのあと読み込み（GPU は使わない:
 *   `n_gpu_layers: 0`）。読み込みの中止は wllama を終わらせる（保存したファイルは残す）。
 * - スレッド: 配信に COOP・COEP があれば（`crossOriginIsolated`）wllama が自動で複数のスレッドにする。無ければ1つ（利用者の決定
 *   2026-12-21「ヘッダーは付けない」）。
 */
import type { AiModel, GenOutcome, PrepareEvent } from '../engine';
import { gb, why, type Driver, type DriverPrep } from './driver';
import { CONTEXT, MODELS, type CpuModel } from './models';
import type { Prompt } from './prompt';
import { DL_BROKEN } from '../localai';

/** The parts of wllama used here (the library is imported when needed). */
export type CacheLike = {
  list: () => Promise<{ name: string; size: number; metadata: { originalURL: string; originalSize: number } }[]>;
  download: (url: string, o: { progressCallback?: (p: { loaded: number; total: number }) => void; signal?: AbortSignal }) => Promise<void>;
  delete: (nameOrURL: string) => Promise<void>;
};
export type WllamaLike = {
  loadModelFromUrl: (url: string, p: Record<string, unknown>) => Promise<void>;
  createChatCompletion: (p: Record<string, unknown>) => Promise<unknown>;
  exit: () => Promise<void>;
};
export type CpuLib = Readonly<{ cache: () => CacheLike; wllama: (cache: CacheLike) => WllamaLike }>;
export type CpuHost = Readonly<{ lib: () => Promise<CpuLib> }>;


async function storedIn(c: CacheLike, m: CpuModel): Promise<'yes' | 'no' | 'broken'> {
  const e = (await c.list()).find(x => x.metadata.originalURL === m.url);
  if (!e) return 'no';
  return e.size === m.bytes ? 'yes' : 'broken';
}

export function cpuDriver(host: CpuHost): Driver {
  let lib: CpuLib | null = null;
  let cache: CacheLike | null = null;
  let w: WllamaLike | null = null;
  let ready = false;
  const get = async (): Promise<{ lib: CpuLib; cache: CacheLike }> => {
    lib ??= await host.lib();
    cache ??= lib.cache();
    return { lib, cache };
  };
  const kill = (): void => {
    const x = w;
    w = null;
    ready = false;
    if (x) void x.exit().catch(() => undefined);
  };

  const prepare = async (model: AiModel, on: (e: PrepareEvent) => void, signal: AbortSignal): Promise<DriverPrep> => {
    const m = MODELS[model].cpu;
    kill();
    let l: { lib: CpuLib; cache: CacheLike };
    try { l = await get(); } catch (e) { return { k: 'fail', x: why(e) }; }
    if (signal.aborted) return { k: 'stop' };
    let have = await storedIn(l.cache, m).catch(() => 'no' as const);
    if (have === 'broken') { await l.cache.delete(m.url).catch(() => undefined); have = 'no'; }
    if (have === 'no') {
      on({ k: 'dl', got: 0, total: gb(m.bytes) });
      try {
        await l.cache.download(m.url, {
          signal,
          progressCallback: ({ loaded }) => { if (!signal.aborted) on({ k: 'dl', got: gb(Math.min(loaded, m.bytes)), total: gb(m.bytes) }); },
        });
      } catch (e) {
        // A download stopped or failed half way is thrown away (never shown as stored).
        await l.cache.delete(m.url).catch(() => undefined);
        return signal.aborted ? { k: 'stop' } : { k: 'fail', x: why(e) };
      }
      if (signal.aborted) { await l.cache.delete(m.url).catch(() => undefined); return { k: 'stop' }; }
      if ((await storedIn(l.cache, m).catch(() => 'no' as const)) !== 'yes') {
        await l.cache.delete(m.url).catch(() => undefined);
        return { k: 'fail', x: DL_BROKEN };
      }
    }
    on({ k: 'load' });
    const x = l.lib.wllama(l.cache);
    w = x;
    const abort = (): void => { if (w === x) kill(); };
    signal.addEventListener('abort', abort);
    try {
      await x.loadModelFromUrl(m.url, { n_ctx: CONTEXT, n_gpu_layers: 0, useCache: true });
    } catch (e) {
      if (w === x) kill();
      return signal.aborted ? { k: 'stop' } : { k: 'fail', x: why(e) };
    } finally {
      signal.removeEventListener('abort', abort);
    }
    if (signal.aborted || w !== x) return { k: 'stop' };
    ready = true;
    return { k: 'ready' };
  };

  const generate = async (p: Prompt, on: (text: string) => void, signal: AbortSignal): Promise<GenOutcome> => {
    const x = w;
    if (!x || !ready) return { k: 'fail', x: 'モデルが読み込まれていません' };
    let out = '';
    try {
      await x.createChatCompletion({
        messages: p.messages, stream: true, max_tokens: p.maxTokens, temperature: p.temperature, abortSignal: signal,
        chat_template_kwargs: { enable_thinking: false },
        onData: (c: { choices?: { delta?: { content?: string | null } }[] }) => {
          const piece = c.choices?.[0]?.delta?.content ?? '';
          if (!piece || signal.aborted) return;
          out += piece;
          on(out);
        },
      });
    } catch (e) {
      if (signal.aborted) return { k: 'done', x: out };
      return { k: 'fail', x: why(e) };
    }
    return { k: 'done', x: out };
  };

  return {
    stored: async (model) => {
      const l = await get();
      return (await storedIn(l.cache, MODELS[model].cpu)) === 'yes';
    },
    prepare,
    generate,
    loaded: () => ready,
    unload: kill,
    remove: async (model) => {
      kill();
      const l = await get();
      await l.cache.delete(MODELS[model].cpu.url);
      return (await storedIn(l.cache, MODELS[model].cpu)) === 'no';
    },
  };
}
