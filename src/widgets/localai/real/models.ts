/**
 * ローカルAIのモデル（P4f、利用者の決定 2026-12-21「Qwen3」「Hugging Face から」）. 区分ごとに Qwen3 の 0.6B・1.7B・4B（どれも
 * Apache-2.0）。GPU（WebLLM）は MLC の形式、CPU（wllama）は GGUF（Q4_K_M）で、ファイルが別。
 *
 * **整合性**（実装ガイド「ローカルAI」）: 取得先はすべて**版（コミット）を固定した URL**（Hugging Face の `resolve/<コミット>/`、
 * WebLLM のモデルの実行部分は GitHub のコミット）。同じ URL からは同じ中身しか届かない。そのうえで WebLLM は設定・実行部分（wasm）・
 * 字句の表を SRI（sha384）で確かめてから使い（`integrity`、違えば失敗）、wllama は保存した大きさが `bytes` と同じかを確かめる
 * （数 GB の sha256 をブラウザで計り直すとメモリを使い切るため、大きさと固定の版で守る）。版を上げるときは、ここの値をまとめて
 * 取り直す（docs/lgd/p4.md「P4f」）。
 */
import type { AiBackend, AiModel } from '../engine';

/** Where the MLC model libraries (WebGPU code) are, at a fixed commit of mlc-ai/binary-mlc-llm-libs. */
const LIB = 'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/b8abdcc3cf23f1ad9ad72c865377d246961ffdc4/web-llm-models/v0_2_87/base/';
const HF = 'https://huggingface.co/';

/** The tokenizer files are the same for the three sizes but tokenizer_config.json of 0.6B. */
const TOKENIZER = {
  'tokenizer.json': 'sha384-bBcp1iraOY8O3lJXFKDjSlRbqFZ2wbSX1HMscuq4lbj4bO+YyBt2tRf6Kj8+hxFw',
  'vocab.json': 'sha384-CxGhTS1NVX8i9hq1UksLhoBAmfigy5nLCs2V87lPshTaQK0mPszWQekwj5z345il',
  'merges.txt': 'sha384-66ul2ScvCaBYS31dLPJCuXn0edZNMSpHMfdd8NGJVfJILx4bqErOeJu24kZXgle0',
} as const;
const TOK_CONFIG = 'sha384-rlrDftLopzGp9C88fYsVl7GDZqsdajkfE8KV+dI9TjEGTl7KDpUFBDFKvnJWcRTN';

export type GpuModel = Readonly<{
  /** WebLLM's model ID (the prebuilt list's name). */
  id: string;
  /** The model files: Hugging Face at a fixed commit (`…/resolve/<commit>/`). */
  url: string;
  lib: string;
  integrity: Readonly<{ config: string; model_lib: string; tokenizer: Readonly<Record<string, string>> }>;
  /** What is downloaded (the weights and the rest), for the space check and the progress in GB. */
  bytes: number;
  vramMB: number;
}>;
/**
 * `sha256` is not checked in the browser (see above): it is the record of which file the fixed URL serves, for checking by hand when
 * the versions are raised (and the unit test keeps its shape).
 */
export type CpuModel = Readonly<{ url: string; bytes: number; sha256: string }>;
export type ModelSpec = Readonly<{ name: string; gpu: GpuModel; cpu: CpuModel }>;

export const MODELS: Readonly<Record<AiModel, ModelSpec>> = {
  軽量: {
    name: 'Qwen3 0.6B',
    gpu: {
      id: 'Qwen3-0.6B-q4f16_1-MLC',
      url: HF + 'mlc-ai/Qwen3-0.6B-q4f16_1-MLC/resolve/8c14ce481d4c692769976ad52afea453a102df19/',
      lib: LIB + 'Qwen3-0.6B-q4f16_1_cs1k-webgpu.wasm',
      integrity: {
        config: 'sha384-9fxUxKNOFFPlaUNBJNRKF5bctTgaxIbd2eszFnw4jzDyqL0O7tuJxJYFqeBz54z4',
        model_lib: 'sha384-SeeQhQSxQeeOLfUYKt6goeqRBtSl26L5TVxpSpaeXRoDelrSE+U3xz6TyZ1a80zL',
        tokenizer: { ...TOKENIZER, 'tokenizer_config.json': 'sha384-90C3zoQBbWu07pgOu61rDik4/yAFs2OwkqdP7u7flKWFQZCfJOO2wBKMRjAEO7cs' },
      },
      bytes: 352_000_000,
      vramMB: 1404,
    },
    cpu: {
      url: HF + 'unsloth/Qwen3-0.6B-GGUF/resolve/50968a4468ef4233ed78cd7c3de230dd1d61a56b/Qwen3-0.6B-Q4_K_M.gguf',
      bytes: 396_705_472,
      sha256: 'ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a',
    },
  },
  標準: {
    name: 'Qwen3 1.7B',
    gpu: {
      id: 'Qwen3-1.7B-q4f16_1-MLC',
      url: HF + 'mlc-ai/Qwen3-1.7B-q4f16_1-MLC/resolve/80b3abcec6c3b3f5355dc0cc99cc4fb578f192bc/',
      lib: LIB + 'Qwen3-1.7B-q4f16_1_cs1k-webgpu.wasm',
      integrity: {
        config: 'sha384-X+UwGfB2vtN1DuSZFxz1/41rzSrFguvyGeha2kgsNuD8HOxT7CgMQqI+8+70J0co',
        model_lib: 'sha384-HYefZvkREfflCquVaivHxf5fs3k3OYE6Zs8texL5vI6FP3g+HWIx8B5/rQu2IvO+',
        tokenizer: { ...TOKENIZER, 'tokenizer_config.json': TOK_CONFIG },
      },
      bytes: 984_000_000,
      vramMB: 2037,
    },
    cpu: {
      url: HF + 'unsloth/Qwen3-1.7B-GGUF/resolve/d7f544eead698dbd1f15126ef60b45a1e1933222/Qwen3-1.7B-Q4_K_M.gguf',
      bytes: 1_107_409_472,
      sha256: 'b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897',
    },
  },
  高品質: {
    name: 'Qwen3 4B',
    gpu: {
      id: 'Qwen3-4B-q4f16_1-MLC',
      url: HF + 'mlc-ai/Qwen3-4B-q4f16_1-MLC/resolve/a5c9fab855e3ccbdfed2e7e69683d75f30332161/',
      lib: LIB + 'Qwen3-4B-q4f16_1_cs1k-webgpu.wasm',
      integrity: {
        config: 'sha384-Yo1DjNqBDvWubvvsyygtHsm1QMVZSH2/kEysKCGdOFTlH3pYFhOkkv5HTm9H7EBV',
        model_lib: 'sha384-cwAPeZ0xlwml4GreBfWz6rgWtDDJX94WJKQozkQMBK9DNE3aPvYeYOWKlHhrMbry',
        tokenizer: { ...TOKENIZER, 'tokenizer_config.json': TOK_CONFIG },
      },
      bytes: 2_279_000_000,
      vramMB: 3432,
    },
    cpu: {
      url: HF + 'unsloth/Qwen3-4B-GGUF/resolve/22c9fc8a8c7700b76a1789366280a6a5a1ad1120/Qwen3-4B-Q4_K_M.gguf',
      bytes: 2_497_281_312,
      sha256: 'f6f851777709861056efcdad3af01da38b31223a3ba26e61a4f8bf3a2195813a',
    },
  },
};

/** The download of a model for a way of running, in bytes. */
export const bytesOf = (m: AiModel, b: AiBackend): number => (b === 'GPU' ? MODELS[m].gpu.bytes : MODELS[m].cpu.bytes);
/** In GB as shown (one decimal, 「約1.0GB」). */
export const gbOfTarget = (m: AiModel, b: AiBackend): number => Math.max(0.1, Math.round(bytesOf(m, b) / 1e8) / 10);
/** Context window (tokens) for both ways of running (WebLLM's prebuilt Qwen3 use 4096). */
export const CONTEXT = 4096;
