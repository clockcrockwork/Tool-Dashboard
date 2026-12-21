/**
 * 実エンジンをブラウザにつなぐところ（P4f）. アプリの入口（`main.ts`）だけが使う（テスト・Storybook は手で動かすエンジン）。
 * ブラウザの機能（Web Worker・Cache Storage・`navigator.storage`・オンラインかどうか）に触るのはここだけ（ESLint で決めてある）。
 *
 * 重い部品は押したときにだけ読む: WebLLM は GPU の Worker（`gpu-worker.ts`）の中、wllama は CPU を使うとき（`import()`）。
 * どれもビルドでは `ai-` で始まる名前のファイルになり、PWA は先に取らず、使ったときに残す（vite.config.ts・`src/sw/sw.ts`）。
 */
import { realAiEngine } from './engine';
import { cpuDriver, type CpuLib } from './cpu';
import { gpuDriver } from './gpu';
import type { AiEngine } from '../engine';

async function loadWllama(): Promise<CpuLib> {
  const [w, wasm] = await Promise.all([import('@wllama/wllama'), import('@wllama/wllama/esm/wasm/wllama.wasm?url')]);
  return {
    cache: () => new w.CacheManager(),
    wllama: (c) => {
      const cacheManager = c as unknown as InstanceType<typeof w.CacheManager>;
      return new w.Wllama({ default: wasm.default }, {
        logger: w.LoggerWithoutDebug, allowOffline: true, cacheManager,
        modelManager: new w.ModelManager({ cacheManager, allowOffline: true, logger: w.LoggerWithoutDebug }),
      }) as unknown as ReturnType<CpuLib['wllama']>;
    },
  };
}

type GpuAdapter = { features: { has: (f: string) => boolean } };
type GpuNav = { requestAdapter: (o?: { powerPreference?: string }) => Promise<GpuAdapter | null> };

/** WebGPU with `shader-f16` (the MLC models are q4f16). No network, nothing downloaded. */
async function gpuUsable(): Promise<boolean> {
  const g = (navigator as Navigator & { gpu?: GpuNav }).gpu;
  if (!g) return false;
  try {
    const a = await g.requestAdapter({ powerPreference: 'high-performance' });
    return !!a && a.features.has('shader-f16');
  } catch {
    return false;
  }
}

export function browserAiEngine(): AiEngine {
  const caches = typeof globalThis.caches === 'undefined' ? null : globalThis.caches;
  return realAiEngine({
    gpu: gpuDriver({
      worker: () => new Worker(new URL('./gpu-worker.ts', import.meta.url), { type: 'module', name: 'ai-gpu' }),
      caches,
    }),
    cpu: cpuDriver({ lib: loadWllama }),
    online: () => navigator.onLine,
    storage: typeof navigator !== 'undefined' && navigator.storage ? navigator.storage : null,
    gpuUsable,
  });
}
