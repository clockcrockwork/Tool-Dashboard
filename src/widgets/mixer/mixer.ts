/**
 * 環境音ミキサーの計算 (prototype `faders`, `mixCls`, `mixLabel`, `mixD`, `mixToggle`, `mixApply` in `xVals()`).
 * 環境音はその場で合成した簡易なノイズ（実装ガイド 付録。device.ts）。
 */
import type { MixLevels } from './data';

/** The four sounds: name and icon (prototype `faders`). */
export const MIX_SOUNDS: readonly (readonly [string, string])[] = [
  ['雨', 'M8 15a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 18 8.5a3.2 3.2 0 0 1-.5 6.5zM9 18v2M13 18v2M17 18v2'],
  ['波', 'M3 9c2.5-3 4.5-3 7 0s4.5 3 7 0 3-2 4-1M3 16c2.5-3 4.5-3 7 0s4.5 3 7 0 3-2 4-1'],
  ['風', 'M3 9h10a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3'],
  ['ノイズ', 'M4 12h1.5l2-6 3 12 3-9 2 5 1.5-2H20'],
];

/** Loudness of each sound at 100 (prototype `mixApply` `scale`). */
export const MIX_SCALE: MixLevels = [0.22, 0.6, 0.5, 0.12];

/** 実行状態（runtime、保存しない）: 鳴っている（実行中の一覧 `active()` に入る）. */
export type MixRun = Readonly<{ on: boolean }>;
export const MIX_IDLE: MixRun = { on: false };

/** Gain of each sound (0 while stopped). */
export function mixGains(levels: MixLevels, on: boolean): number[] {
  return levels.map((v, i) => (on ? v / 100 * (MIX_SCALE[i] ?? 0) : 0));
}

export type Fader = { i: number; label: string; d: string; v: number; h: string };

export function faders(levels: MixLevels): Fader[] {
  return MIX_SOUNDS.map(([n, d], i) => ({ i, label: n + 'の音量', d, v: levels[i] ?? 0, h: String(levels[i] ?? 0) + '%' }));
}

/** A slider value as a whole volume 0–100. */
export function clampLevel(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
}

export function setLevel(levels: MixLevels, i: number, v: unknown): MixLevels {
  return levels.map((x, j) => (j === i ? clampLevel(v) : x)) as unknown as MixLevels;
}

export function mixButton(on: boolean): { cls: string; label: string; d: string } {
  return on
    ? { cls: 'on', label: '環境音を停止', d: 'M8 5v14M16 5v14' }
    : { cls: '', label: '環境音を再生', d: 'M8 5.5v13l11-6.5z' };
}
