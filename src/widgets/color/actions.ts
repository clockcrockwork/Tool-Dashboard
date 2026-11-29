/** カラーピッカーの操作（部品とテストで同じもの）. */
import type { Dashboard } from '../../app/store/store';
import { copyResult } from '../shared/copy-result';
import { HUE_MAX, SL_MAX, inRange, type ColorData } from './data';
import { colorView, hexCopied } from './color';

/** Sets one slider (whole numbers within its range; anything else changes nothing). */
export function colorSet(d: Dashboard, id: string, k: keyof ColorData, v: number): void {
  const x = inRange(Math.round(v), k === 'hue' ? HUE_MAX : SL_MAX);
  if (x === null) return;
  d.setData<ColorData>(id, { ...d.dataOf<ColorData>(id), [k]: x });
}
/** 色相の見本: the hue with 彩度 55・明度 52. */
export const colorPreset = (d: Dashboard, id: string, h: number): void => { d.setData<ColorData>(id, { hue: h, sat: 55, lit: 52 }); };

/** カラーコードをコピー (「#xxxxxx をコピー」 only after the clipboard took the text). */
export function colorCopy(d: Dashboard, id: string): Promise<boolean> {
  const hex = colorView(d.dataOf<ColorData>(id)).hex;
  return copyResult(d, hex, hexCopied(hex));
}
