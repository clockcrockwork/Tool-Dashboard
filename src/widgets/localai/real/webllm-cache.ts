/**
 * WebLLM が保存したモデルを Cache Storage から直接見る・消す（P4f）. WebLLM の本体（数 MB）を読み込まずに「保存済みか」を答える
 * ため（ページを開いただけで重い部品を読まない）。WebLLM の保存の形（`cacheBackend: 'cache'`）のまま:
 * - `webllm/model`: `tensor-cache.json` と、その `records[].dataPath` の重み、字句の表（どれもモデルの URL の下）。
 * - `webllm/config`: `mlc-chat-config.json`。`webllm/wasm`: モデルの実行部分（`lib`）。
 * 保存済み = 重みがすべて・字句の表（`tokenizer.json`）・設定・実行部分がそろっている（どれかが欠けると、オフラインでは読み込めない）。消すときは、モデルの URL の下と実行部分を消す（ダウンロードの途中で
 * 止めたものも同じ。半端なものを保存済みに見せない）。
 */
import type { GpuModel } from './models';

export type CacheHost = Pick<CacheStorage, 'has' | 'open'>;

const MODEL = 'webllm/model';
const CONFIG = 'webllm/config';
const WASM = 'webllm/wasm';

export async function gpuStored(caches: CacheHost, m: GpuModel): Promise<boolean> {
  if (!(await caches.has(MODEL)) || !(await caches.has(WASM))) return false;
  const model = await caches.open(MODEL);
  const res = await model.match(new URL('tensor-cache.json', m.url).href);
  if (!res) return false;
  let records: unknown;
  try { records = ((await res.json()) as { records?: unknown }).records; } catch { return false; }
  if (!Array.isArray(records) || !records.length) return false;
  for (const r of records) {
    const p = (r as { dataPath?: unknown } | null)?.dataPath;
    if (typeof p !== 'string' || !(await model.match(new URL(p, m.url).href))) return false;
  }
  if (!(await model.match(new URL('tokenizer.json', m.url).href))) return false;
  if (!(await caches.has(CONFIG)) || !(await (await caches.open(CONFIG)).match(new URL('mlc-chat-config.json', m.url).href))) return false;
  return !!(await (await caches.open(WASM)).match(m.lib));
}

/** Deletes what WebLLM keeps for this model (true: nothing of it is left). */
export async function gpuRemove(caches: CacheHost, m: GpuModel): Promise<boolean> {
  for (const name of [MODEL, CONFIG]) {
    if (!(await caches.has(name))) continue;
    const c = await caches.open(name);
    for (const req of await c.keys()) if (req.url.startsWith(m.url)) await c.delete(req);
  }
  if (await caches.has(WASM)) await (await caches.open(WASM)).delete(m.lib);
  return true;
}
