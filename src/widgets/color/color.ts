/**
 * カラーピッカーの表示 (prototype `hex`, `presets`, `satA` / `satB` / `litM` in `renderVals()` / `xVals()`). 純粋な関数.
 * 色の変換は `src/tools/color/hex.ts` の `hslToHex`（プロトタイプの `hex(h, s, l)`）.
 */
import { hslToHex } from '../../tools/color/hex';
import type { ColorData } from './data';

/** 色相の見本 5つ（彩度 55・明度 52）. */
export const PRESET_HUES = [205, 28, 150, 265, 340] as const;

export type ColorView = Readonly<{ hex: string; satA: string; satB: string; litM: string }>;

export function colorView(c: ColorData): ColorView {
  return {
    hex: hslToHex(c.hue, c.sat, c.lit),
    satA: hslToHex(c.hue, 0, c.lit),
    satB: hslToHex(c.hue, 100, c.lit),
    litM: hslToHex(c.hue, c.sat, 50),
  };
}

export const presets = (): { h: number; bg: string; label: string }[] =>
  PRESET_HUES.map(h => ({ h, bg: hslToHex(h, 55, 52), label: '色相 ' + String(h) }));

/** The toast after copying (prototype `hex + ' をコピー'`). */
export const hexCopied = (hex: string): string => hex + ' をコピー';
