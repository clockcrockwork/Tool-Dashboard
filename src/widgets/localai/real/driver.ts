/**
 * GPU（WebLLM）と CPU（wllama）の動かし方を同じ形にしたもの（P4f）. `engine.ts`（実エンジン）が、ダウンロードの前の確かめ（オフライン・
 * 空き容量・保存の永続化）と、どちらか1つだけをメモリに載せることを受け持ち、ここはそれぞれのライブラリとのやり取りだけ。
 */
import type { AiModel, GenOutcome, PrepareEvent } from '../engine';
import type { Prompt } from './prompt';

/** How a preparation ended: ready, failed (its words), or stopped by 「中止」 (its download thrown away, or the load let go). */
export type DriverPrep = Readonly<{ k: 'ready' }> | Readonly<{ k: 'fail'; x: string }> | Readonly<{ k: 'stop' }>;

export type Driver = Readonly<{
  stored: (m: AiModel) => Promise<boolean>;
  /**
   * Downloads (when not stored; `on({ k: 'dl' })` in GB) and loads (`on({ k: 'load' })`). `signal` is 「中止」: while downloading,
   * the download stops and what came is deleted; while loading, the load stops and the stored files stay.
   */
  prepare: (m: AiModel, on: (e: PrepareEvent) => void, signal: AbortSignal) => Promise<DriverPrep>;
  /** Streams the whole text so far (`on`); `signal` stops it (the model stays loaded). */
  generate: (p: Prompt, on: (text: string) => void, signal: AbortSignal) => Promise<GenOutcome>;
  /** A model is in memory. */
  loaded: () => boolean;
  unload: () => void;
  remove: (m: AiModel) => Promise<boolean>;
}>;

/** Bytes as the band's GB (one decimal is shown; keep two here). */
export const gb = (bytes: number): number => Math.round(bytes / 1e7) / 100;

/** A short reason from what a library threw (for the console and the failure note). */
export function why(e: unknown): string {
  if (e instanceof Error) return (e.name && e.name !== 'Error' ? e.name + ': ' : '') + e.message;
  return String(e);
}
