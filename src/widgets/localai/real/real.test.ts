import { describe, expect, it, vi } from 'vitest';
import type { AiModel, AiTarget, PrepareEvent } from '../engine';
import { AI_GB, AI_NAME } from '../localai';
import { MODELS, bytesOf, gbOfTarget } from './models';
import { CHAT_BUDGET, promptOf, visibleAnswer } from './prompt';
import { gpuRemove, gpuStored, type CacheHost } from './webllm-cache';
import { appConfigOf, gpuDriver, type WorkerLike } from './gpu';
import { cpuDriver, type CacheLike, type CpuLib, type WllamaLike } from './cpu';
import { FULL_TEXT, NO_GPU_TEXT, OFFLINE_TEXT, SPACE_MARGIN, realAiEngine, type StorageLike } from './engine';
import type { Driver, DriverPrep } from './driver';
import type { GpuIn, GpuOut } from './gpu-worker';

const flush = async (): Promise<void> => { for (let i = 0; i < 3; i++) await new Promise<void>(r => { setTimeout(r, 0); }); };
const LEVELS: AiModel[] = ['軽量', '標準', '高品質'];

describe('P4f models: pinned, checked, and the sizes shown match the files', () => {
  it('every file is at a fixed commit (Hugging Face resolve/<commit>/, the MLC library at a commit)', () => {
    for (const m of LEVELS) {
      const s = MODELS[m];
      expect(s.gpu.url).toMatch(/^https:\/\/huggingface\.co\/mlc-ai\/Qwen3-[\d.]+B-q4f16_1-MLC\/resolve\/[0-9a-f]{40}\/$/);
      expect(s.gpu.lib).toMatch(/^https:\/\/raw\.githubusercontent\.com\/mlc-ai\/binary-mlc-llm-libs\/[0-9a-f]{40}\/.+\.wasm$/);
      expect(s.cpu.url).toMatch(/^https:\/\/huggingface\.co\/unsloth\/Qwen3-[\d.]+B-GGUF\/resolve\/[0-9a-f]{40}\/Qwen3-[\d.]+B-Q4_K_M\.gguf$/);
      expect(s.gpu.integrity.config).toMatch(/^sha384-/);
      expect(s.gpu.integrity.model_lib).toMatch(/^sha384-/);
      expect(Object.keys(s.gpu.integrity.tokenizer).sort()).toEqual(['merges.txt', 'tokenizer.json', 'tokenizer_config.json', 'vocab.json']);
      expect(s.cpu.sha256).toMatch(/^[0-9a-f]{64}$/);
      // The name shown in the settings is the model's.
      expect(s.gpu.id.startsWith(AI_NAME[m].replace(' ', '-'))).toBe(true);
    }
  });
  it('the GB in the band and the settings are the sizes of the files (GPU and CPU differ)', () => {
    for (const m of LEVELS) for (const b of ['GPU', 'CPU'] as const) expect(AI_GB[m][b]).toBe(gbOfTarget(m, b));
    expect(bytesOf('標準', 'CPU')).toBe(MODELS['標準'].cpu.bytes);
  });
  it("WebLLM's record keeps the fixed URL, the SRI (a mismatch fails) and a 4096-token context", () => {
    const c = appConfigOf(MODELS['軽量'].gpu);
    expect(c.cacheBackend).toBe('cache');
    expect(c.model_list[0]).toMatchObject({
      model: MODELS['軽量'].gpu.url, model_id: MODELS['軽量'].gpu.id, model_lib: MODELS['軽量'].gpu.lib,
      overrides: { context_window_size: 4096 }, integrity: { onFailure: 'error', config: MODELS['軽量'].gpu.integrity.config },
    });
  });
});

describe('P4f prompt: the request as a conversation for the model', () => {
  it('translate: only the translation, the tone, 自動 lets the model tell the language', () => {
    const p = promptOf({ runId: 1, task: 'translate', text: 'Hello', from: '自動', to: '日本語', tone: '丁寧' });
    expect(p.messages[0]?.role).toBe('system');
    // In English (small models follow it better); 自動 names no source language.
    expect(p.messages[0]?.content).toContain('Translate the text the user sends into Japanese.');
    expect(p.messages[0]?.content).toContain('です・ます');
    expect(p.messages[0]?.content).toContain('Output only the Japanese translation');
    expect(p.messages[0]?.content).toContain('only translate it');
    // The target is said again next to the text (small models otherwise echo it).
    expect(p.messages[1]).toEqual({ role: 'user', content: 'Translate into Japanese:\n\nHello' });
    expect(promptOf({ runId: 1, task: 'translate', text: 'a', from: '日本語', to: '中国語', tone: '簡潔' }).messages[0]?.content).toContain('from Japanese into Simplified Chinese');
    expect(p.maxTokens).toBe(64);
    expect(p.temperature).toBeLessThan(0.5);
    expect(promptOf({ runId: 1, task: 'translate', text: 'x'.repeat(5000), from: '英語', to: '日本語', tone: '自然' }).maxTokens).toBe(2048);
  });
  it('chat: the length, the newest turns within the budget, and the model sees the user first', () => {
    const short = promptOf({ runId: 1, task: 'chat', turns: [{ r: 'u', t: 'やあ' }], len: '短め' });
    expect(short.maxTokens).toBe(256);
    expect(short.messages.map(m => m.role)).toEqual(['system', 'user']);
    expect(short.messages[0]?.content).toContain('Reply in the language the user writes in');
    expect(short.messages[0]?.content).toContain('two or three sentences');
    const big = 'あ'.repeat(CHAT_BUDGET - 10);
    const p = promptOf({ runId: 1, task: 'chat', len: '長め', turns: [{ r: 'u', t: '最初' }, { r: 'a', t: big }, { r: 'u', t: '続き' }, { r: 'a', t: '答え' }, { r: 'u', t: '最後の質問' }] });
    expect(p.maxTokens).toBe(1200);
    // The long answer does not fit with the newer ones: the conversation starts at the user's 「続き」.
    expect(p.messages.slice(1).map(m => m.content)).toEqual(['続き', '答え', '最後の質問']);
    const huge = promptOf({ runId: 1, task: 'chat', len: '普通', turns: [{ r: 'u', t: 'い'.repeat(CHAT_BUDGET * 2) }] });
    expect(huge.messages[1]?.content).toHaveLength(CHAT_BUDGET);
  });
  it('thinking is never shown, also while it is still being written', () => {
    expect(visibleAnswer('<think>\nうーん\n</think>\n\nこんにちは')).toBe('こんにちは');
    expect(visibleAnswer('<think>考え中')).toBe('');
    expect(visibleAnswer('  答え')).toBe('答え');
  });
});

const urlOf = (u: RequestInfo | URL): string => (typeof u === 'string' ? u : u instanceof URL ? u.href : u.url);
/** A Cache Storage in memory (the parts WebLLM's files are read with). */
function fakeCaches(): CacheHost & { put: (name: string, url: string, body: string) => void; urls: (name: string) => string[] } {
  const store = new Map<string, Map<string, string>>();
  const cache = (name: string): Cache => {
    const m = store.get(name) ?? new Map<string, string>();
    store.set(name, m);
    return {
      match: (u: RequestInfo | URL) => Promise.resolve(m.has(urlOf(u)) ? new Response(m.get(urlOf(u))) : undefined),
      keys: () => Promise.resolve([...m.keys()].map(u => new Request(u))),
      delete: (r: RequestInfo | URL) => Promise.resolve(m.delete(urlOf(r))),
    } as unknown as Cache;
  };
  return {
    has: (name: string) => Promise.resolve(store.has(name)),
    open: (name: string) => Promise.resolve(cache(name)),
    put: (name, url, body) => { const m = store.get(name) ?? new Map<string, string>(); m.set(url, body); store.set(name, m); },
    urls: name => [...(store.get(name)?.keys() ?? [])],
  };
}
const G = MODELS['軽量'].gpu;
function storeGpu(c: ReturnType<typeof fakeCaches>, shards = 2): void {
  c.put('webllm/model', G.url + 'tensor-cache.json', JSON.stringify({ records: Array.from({ length: shards }, (_, i) => ({ dataPath: 'params_shard_' + String(i) + '.bin' })) }));
  for (let i = 0; i < shards; i++) c.put('webllm/model', G.url + 'params_shard_' + String(i) + '.bin', 'w');
  c.put('webllm/model', G.url + 'tokenizer.json', '{}');
  c.put('webllm/config', G.url + 'mlc-chat-config.json', '{}');
  c.put('webllm/wasm', G.lib, 'lib');
}

describe("P4f GPU storage: WebLLM's files are read without loading WebLLM", () => {
  it('stored only when every weight and the library are there', async () => {
    const c = fakeCaches();
    expect(await gpuStored(c, G)).toBe(false);
    storeGpu(c);
    expect(await gpuStored(c, G)).toBe(true);
    // Another model's files do not count.
    expect(await gpuStored(c, MODELS['標準'].gpu)).toBe(false);
    // Without the tokenizer or the config it cannot load offline: not stored.
    await (await c.open('webllm/model')).delete(G.url + 'tokenizer.json');
    expect(await gpuStored(c, G)).toBe(false);
    storeGpu(c);
    await (await c.open('webllm/config')).delete(G.url + 'mlc-chat-config.json');
    expect(await gpuStored(c, G)).toBe(false);
  });
  it('a download stopped half way (a weight missing) is not stored; removing leaves nothing of the model', async () => {
    const c = fakeCaches();
    storeGpu(c, 3);
    c.put('webllm/model', MODELS['標準'].gpu.url + 'tensor-cache.json', '{}');
    await (await c.open('webllm/model')).delete(G.url + 'params_shard_2.bin');
    expect(await gpuStored(c, G)).toBe(false);
    expect(await gpuRemove(c, G)).toBe(true);
    expect(c.urls('webllm/model')).toEqual([MODELS['標準'].gpu.url + 'tensor-cache.json']);
    expect(c.urls('webllm/config')).toEqual([]);
    expect(c.urls('webllm/wasm')).toEqual([]);
  });
});

/** A worker standing in for gpu-worker.ts: records what was posted; the test answers. */
function fakeWorker(): WorkerLike & { sent: GpuIn[]; ended: boolean; reply: (m: GpuOut) => void } {
  const w = {
    sent: [] as GpuIn[],
    ended: false,
    onmessage: null as WorkerLike['onmessage'],
    onerror: null as WorkerLike['onerror'],
    postMessage: (m: GpuIn) => { w.sent.push(m); },
    terminate: () => { w.ended = true; },
    reply: (m: GpuOut) => { w.onmessage?.({ data: m } as MessageEvent<GpuOut>); },
  };
  return w;
}

describe('P4f GPU driver (the page side of the WebLLM worker)', () => {
  const setup = () => {
    const workers: ReturnType<typeof fakeWorker>[] = [];
    const caches = fakeCaches();
    const d = gpuDriver({ worker: () => { const w = fakeWorker(); workers.push(w); return w; }, caches });
    return { d, workers, caches };
  };
  it('download → loading → ready from WebLLM\'s progress words; generating streams the whole text', async () => {
    const { d, workers } = setup();
    const ev: PrepareEvent[] = [];
    const ac = new AbortController();
    const p = d.prepare('軽量', e => ev.push(e), ac.signal);
    await flush();
    const w = workers[0];
    if (!w) throw new Error('no worker');
    expect(w.sent[0]).toMatchObject({ k: 'load', id: G.id });
    w.reply({ k: 'progress', p: 0.5, text: 'Fetching param cache[3/9]: 170MB fetched.' });
    w.reply({ k: 'progress', p: 1, text: 'Loading model from cache[1/9]: 0MB loaded.' });
    w.reply({ k: 'progress', p: 1, text: 'Finish loading on WebGPU' });
    w.reply({ k: 'loaded' });
    expect(await p).toEqual({ k: 'ready' });
    expect(ev[0]).toEqual({ k: 'dl', got: 0.18, total: 0.35 });
    expect(ev.slice(1)).toEqual([{ k: 'load' }, { k: 'load' }]);
    expect(d.loaded()).toBe(true);

    const seen: string[] = [];
    const g = d.generate({ messages: [{ role: 'user', content: 'hi' }], maxTokens: 10, temperature: 0.5 }, t => seen.push(t), new AbortController().signal);
    const sent = w.sent[1];
    if (sent?.k !== 'gen') throw new Error('no gen');
    w.reply({ k: 'tok', n: sent.n - 1, text: 'old run' });
    w.reply({ k: 'tok', n: sent.n, text: 'こん' });
    w.reply({ k: 'end', n: sent.n, text: 'こんにちは' });
    expect(await g).toEqual({ k: 'done', x: 'こんにちは' });
    expect(seen).toEqual(['こん']);
  });
  it('「中止」 while downloading ends the worker and throws away what came; while loading the files stay', async () => {
    const { d, workers, caches } = setup();
    const a1 = new AbortController();
    const p1 = d.prepare('軽量', () => {}, a1.signal);
    await flush();
    workers[0]?.reply({ k: 'progress', p: 0.1, text: 'Fetching param cache[1/9]' });
    a1.abort();
    expect(await p1).toEqual({ k: 'stop' });
    expect(workers[0]?.ended).toBe(true);
    await flush();
    expect(await gpuStored(caches, G)).toBe(false);

    storeGpu(caches);
    const a2 = new AbortController();
    const p2 = d.prepare('軽量', () => {}, a2.signal);
    await flush();
    workers[1]?.reply({ k: 'progress', p: 0, text: 'Loading model from cache[1/9]' });
    a2.abort();
    expect(await p2).toEqual({ k: 'stop' });
    expect(workers[1]?.ended).toBe(true);
    await flush();
    expect(await gpuStored(caches, G)).toBe(true);
    expect(d.loaded()).toBe(false);
  });
  it('a stored model is loading from the start: WebLLM\'s first words are not a download, and 「中止」 keeps the files', async () => {
    const { d, workers, caches } = setup();
    storeGpu(caches);
    for (const words of [[], ['Start to fetch params'], ['Finish initializing the Wasm Server..', 'Start to fetch params']]) {
      const ev: PrepareEvent[] = [];
      const ac = new AbortController();
      const p = d.prepare('軽量', e => ev.push(e), ac.signal);
      await flush();
      const w = workers.at(-1);
      for (const text of words) w?.reply({ k: 'progress', p: 0, text });
      ac.abort();
      expect(await p).toEqual({ k: 'stop' });
      expect(w?.ended).toBe(true);
      await flush();
      expect(await gpuStored(caches, G)).toBe(true);
      expect(ev.length).toBeGreaterThan(0);
      expect(ev.every(e => e.k === 'load')).toBe(true);
    }
    // 「中止」 before the worker starts: nothing started, nothing deleted.
    const ac = new AbortController();
    const p = d.prepare('軽量', () => {}, ac.signal);
    ac.abort();
    expect(await p).toEqual({ k: 'stop' });
    expect(await gpuStored(caches, G)).toBe(true);
  });
  it('a failure (SRI, memory) is the failure; stopping a generation keeps the model loaded', async () => {
    const { d, workers } = setup();
    const p = d.prepare('軽量', () => {}, new AbortController().signal);
    await flush();
    workers[0]?.reply({ k: 'fail', x: 'Error: integrity check failed' });
    expect(await p).toEqual({ k: 'fail', x: 'Error: integrity check failed' });
    expect(workers[0]?.ended).toBe(true);

    const p2 = d.prepare('軽量', () => {}, new AbortController().signal);
    await flush();
    workers[1]?.reply({ k: 'loaded' });
    await p2;
    const ac = new AbortController();
    const g = d.generate({ messages: [], maxTokens: 10, temperature: 0.5 }, () => {}, ac.signal);
    const sent = workers[1]?.sent[1];
    if (sent?.k !== 'gen') throw new Error('no gen');
    workers[1]?.reply({ k: 'tok', n: sent.n, text: '途中' });
    ac.abort();
    expect(await g).toEqual({ k: 'done', x: '途中' });
    expect(workers[1]?.sent.at(-1)).toEqual({ k: 'stop' });
    expect(d.loaded()).toBe(true);
    d.unload();
    expect(workers[1]?.ended).toBe(true);
    expect(await d.generate({ messages: [], maxTokens: 1, temperature: 0 }, () => {}, new AbortController().signal)).toMatchObject({ k: 'fail' });
  });
});

/** wllama's cache and engine in memory. */
function fakeWllama(o: { size?: (url: string) => number; failLoad?: boolean; gate?: Promise<void> } = {}) {
  const files = new Map<string, number>();
  const log: string[] = [];
  let lastParams: Record<string, unknown> = {};
  const cache: CacheLike = {
    list: () => Promise.resolve([...files].map(([u, size]) => ({ name: u, size, metadata: { originalURL: u, originalSize: size } }))),
    download: async (url, { progressCallback, signal }) => {
      log.push('download');
      progressCallback?.({ loaded: 100_000_000, total: 0 });
      await o.gate;
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      files.set(url, o.size ? o.size(url) : MODELS['軽量'].cpu.bytes);
    },
    delete: (u) => { log.push('delete'); files.delete(u); return Promise.resolve(); },
  };
  const engine: WllamaLike = {
    loadModelFromUrl: (_u, p) => { log.push('load'); lastParams = p; return o.failLoad ? Promise.reject(new Error('out of memory')) : Promise.resolve(); },
    createChatCompletion: async (p) => {
      lastParams = p;
      const onData = p['onData'] as (c: unknown) => void;
      for (const piece of ['こん', 'にちは']) onData({ choices: [{ delta: { content: piece } }] });
      return Promise.resolve();
    },
    exit: () => { log.push('exit'); return Promise.resolve(); },
  };
  let loads = 0;
  const lib = (): Promise<CpuLib> => { loads++; return Promise.resolve({ cache: () => cache, wllama: () => engine }); };
  return { files, log, lib, params: () => lastParams, loads: () => loads };
}

describe('P4f CPU driver (wllama)', () => {
  const C = MODELS['軽量'].cpu;
  it('downloads at the fixed URL, checks the size, loads on the CPU only; generation streams the whole text', async () => {
    const f = fakeWllama();
    const d = cpuDriver({ lib: f.lib });
    expect(await d.stored('軽量')).toBe(false);
    const ev: PrepareEvent[] = [];
    expect(await d.prepare('軽量', e => ev.push(e), new AbortController().signal)).toEqual({ k: 'ready' });
    expect(f.files.get(C.url)).toBe(C.bytes);
    expect(ev).toEqual([{ k: 'dl', got: 0, total: 0.4 }, { k: 'dl', got: 0.1, total: 0.4 }, { k: 'load' }]);
    expect(f.params()).toMatchObject({ n_ctx: 4096, n_gpu_layers: 0, useCache: true });
    expect(await d.stored('軽量')).toBe(true);
    const seen: string[] = [];
    expect(await d.generate({ messages: [{ role: 'user', content: 'hi' }], maxTokens: 9, temperature: 0.2 }, t => seen.push(t), new AbortController().signal)).toEqual({ k: 'done', x: 'こんにちは' });
    expect(seen).toEqual(['こん', 'こんにちは']);
    expect(f.params()).toMatchObject({ stream: true, max_tokens: 9, chat_template_kwargs: { enable_thinking: false } });
    // The library is read once.
    expect(f.loads()).toBe(1);
  });
  it('a file of the wrong size is broken: deleted, and the failure says so; a stored broken file is fetched again', async () => {
    const f = fakeWllama({ size: () => 123 });
    const d = cpuDriver({ lib: f.lib });
    const r = await d.prepare('軽量', () => {}, new AbortController().signal);
    expect(r).toEqual({ k: 'fail', x: 'ダウンロードしたファイルが壊れています。もう一度準備してください' });
    expect(f.files.has(C.url)).toBe(false);

    const g = fakeWllama();
    g.files.set(C.url, 5);
    const d2 = cpuDriver({ lib: g.lib });
    expect(await d2.stored('軽量')).toBe(false);
    expect(await d2.prepare('軽量', () => {}, new AbortController().signal)).toEqual({ k: 'ready' });
    expect(g.log.slice(0, 2)).toEqual(['delete', 'download']);
  });
  it('「中止」 during the download deletes what came; a failed load keeps the stored file', async () => {
    let open: () => void = () => {};
    const f = fakeWllama({ gate: new Promise<void>((r) => { open = r; }) });
    const d = cpuDriver({ lib: f.lib });
    const ac = new AbortController();
    const p = d.prepare('軽量', () => {}, ac.signal);
    await flush();
    ac.abort();
    open();
    expect(await p).toEqual({ k: 'stop' });
    expect(f.files.size).toBe(0);
    expect(f.log).toContain('delete');

    const g = fakeWllama({ failLoad: true });
    const d2 = cpuDriver({ lib: g.lib });
    expect(await d2.prepare('軽量', () => {}, new AbortController().signal)).toEqual({ k: 'fail', x: 'out of memory' });
    expect(g.files.get(C.url)).toBe(C.bytes);
    expect(d2.loaded()).toBe(false);
    expect(await d2.remove('軽量')).toBe(true);
    expect(g.files.size).toBe(0);
  });
});

/** A driver the test drives. */
function fakeDriver(o: { stored?: boolean; prep?: DriverPrep } = {}) {
  let loaded = false;
  const calls: string[] = [];
  const d: Driver = {
    stored: () => Promise.resolve(o.stored ?? false),
    prepare: (m, on) => { calls.push('prepare ' + m); on({ k: 'load' }); loaded = (o.prep ?? { k: 'ready' }).k === 'ready'; return Promise.resolve(o.prep ?? { k: 'ready' }); },
    generate: (_p, on) => { calls.push('generate'); on('<think>x</think>\n答'); on('<think>x</think>\n答え'); return Promise.resolve({ k: 'done', x: '<think>x</think>\n答え\n' }); },
    loaded: () => loaded,
    unload: () => { calls.push('unload'); loaded = false; },
    remove: () => Promise.resolve(true),
  };
  return { d, calls };
}
const T: AiTarget = { model: '標準', backend: 'GPU' };

describe('P4f real engine: the checks before a download, one model in memory', () => {
  const host = (o: { online?: boolean; f16?: boolean; storage?: StorageLike | null; gpu?: ReturnType<typeof fakeDriver>; cpu?: ReturnType<typeof fakeDriver> } = {}) => {
    const gpu = o.gpu ?? fakeDriver();
    const cpu = o.cpu ?? fakeDriver();
    return { gpu, cpu, e: realAiEngine({ gpu: gpu.d, cpu: cpu.d, online: () => o.online ?? true, storage: o.storage === undefined ? null : o.storage, gpuUsable: () => Promise.resolve(o.f16 ?? true) }) };
  };
  it('offline: nothing starts (the words say why); a stored model still loads offline', async () => {
    const a = host({ online: false });
    expect(await a.e.prepare(T, () => {}).done).toEqual({ k: 'fail', x: OFFLINE_TEXT });
    expect(a.gpu.calls).toEqual([]);
    const b = host({ online: false, gpu: fakeDriver({ stored: true }) });
    expect(await b.e.prepare(T, () => {}).done).toEqual({ k: 'ready' });
  });
  it('not enough room for the model and the margin: 空き容量不足 with how much more is needed; enough room asks to persist', async () => {
    const need = MODELS['標準'].gpu.bytes + SPACE_MARGIN;
    const small = host({ storage: { estimate: () => Promise.resolve({ quota: need - 250_000_000, usage: 0 }) } });
    expect(await small.e.prepare(T, () => {}).done).toEqual({ k: 'space', x: 'この端末の空き容量が足りません（あと約0.3GB必要です）' });
    expect(small.gpu.calls).toEqual([]);

    const persist = vi.fn(() => Promise.resolve(true));
    const ok = host({ storage: { estimate: () => Promise.resolve({ quota: need * 2, usage: 0 }), persisted: () => Promise.resolve(false), persist } });
    expect(await ok.e.prepare(T, () => {}).done).toEqual({ k: 'ready' });
    expect(persist).toHaveBeenCalledTimes(1);
    // Already persisted, or the estimate fails: it goes on.
    const persist2 = vi.fn(() => Promise.resolve(true));
    const known = host({ storage: { estimate: () => Promise.reject(new Error('no')), persisted: () => Promise.resolve(true), persist: persist2 } });
    expect(await known.e.prepare(T, () => {}).done).toEqual({ k: 'ready' });
    expect(persist2).not.toHaveBeenCalled();
  });
  it('one model in memory: preparing the CPU unloads the GPU; the answer never shows thinking', async () => {
    const a = host();
    await a.e.prepare(T, () => {}).done;
    await a.e.prepare({ model: '標準', backend: 'CPU' }, () => {}).done;
    expect(a.gpu.calls).toEqual(['prepare 標準', 'unload']);
    const seen: string[] = [];
    const g = a.e.generate({ runId: 1, task: 'chat', turns: [{ r: 'u', t: 'hi' }], len: '短め' }, t => seen.push(t));
    expect(await g.done).toEqual({ k: 'done', x: '答え' });
    expect(seen).toEqual(['答', '答え']);
    expect(a.cpu.calls).toContain('generate');
    a.e.unload();
    expect(a.cpu.calls.at(-1)).toBe('unload');
  });
  it('a GPU without shader-f16: the GPU way downloads nothing and says why; the CPU way still runs', async () => {
    const a = host({ f16: false });
    expect(await a.e.gpu?.()).toBe(false);
    expect(await a.e.prepare(T, () => {}).done).toEqual({ k: 'fail', x: NO_GPU_TEXT });
    expect(a.gpu.calls).toEqual([]);
    expect(await a.e.prepare({ model: '標準', backend: 'CPU' }, () => {}).done).toEqual({ k: 'ready' });
  });
  it('the browser refusing to write (its quota) is 空き容量不足, not a failed download', async () => {
    const a = host({ cpu: fakeDriver({ prep: { k: 'fail', x: "QuotaExceededError: Failed to execute 'write' on 'FileSystemSyncAccessHandle': No space available for this operation" } }) });
    expect(await a.e.prepare({ model: '軽量', backend: 'CPU' }, () => {}).done).toEqual({ k: 'space', x: FULL_TEXT });
  });
  it('a stopped preparation ends without the failure words of a broken download', async () => {
    const a = host({ gpu: fakeDriver({ prep: { k: 'stop' } }) });
    expect(await a.e.prepare(T, () => {}).done).toEqual({ k: 'fail', x: '中止しました' });
  });
});
