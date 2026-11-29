/**
 * カラーピッカーの記録 (区画 `w:color` の data): 最後の色相・彩度・明度（実装ガイド 6章「操作部品の最後の状態」`hue` `sat` `lit`）.
 */
import type { WidgetDataDef } from '../../app/store/store';
import { isNum, isObj } from '../shared/guards';

export type ColorData = { hue: number; sat: number; lit: number };

export const HUE_MAX = 360;
export const SL_MAX = 100;

export function initialColor(): ColorData {
  return { hue: 205, sat: 55, lit: 52 };
}

/** A whole number within 0…max, or null. */
export const inRange = (v: unknown, max: number): number | null => (isNum(v) && Number.isInteger(v) && v >= 0 && v <= max ? v : null);

export const colorData: WidgetDataDef<ColorData> = {
  version: 1,
  initial: () => initialColor(),
  sanitize: raw => {
    if (!isObj(raw)) return null;
    const init = initialColor();
    return { hue: inRange(raw.hue, HUE_MAX) ?? init.hue, sat: inRange(raw.sat, SL_MAX) ?? init.sat, lit: inRange(raw.lit, SL_MAX) ?? init.lit };
  },
};
