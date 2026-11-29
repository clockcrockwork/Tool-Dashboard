/**
 * 環境音ミキサーの記録 (区画 `w:mixer` の data): 4つの音（雨・波・風・ノイズ）の音量 0〜100. プロトタイプの `mix`（保存のキー
 * `PK()` にある「操作部品の最後の状態」、実装ガイド 6章）。鳴っているかどうか（プロトタイプ `mixOn`）は保存しない（status.ts の runtime）。
 */
import type { WidgetDataDef } from '../../app/store/store';
import { isNum, isObj } from '../shared/guards';

export type MixLevels = readonly [number, number, number, number];
export type MixerData = { levels: MixLevels };

/** プロトタイプ `D()` の `mix: [60, 35, 0, 0]`. */
export function initialMixer(): MixerData {
  return { levels: [60, 35, 0, 0] };
}

/** A whole volume 0–100, or null. */
export function levelOf(v: unknown): number | null {
  return isNum(v) && Number.isInteger(v) && v >= 0 && v <= 100 ? v : null;
}

export const mixerData: WidgetDataDef<MixerData> = {
  version: 1,
  initial: () => initialMixer(),
  sanitize: (raw) => {
    if (!isObj(raw) || !Array.isArray(raw.levels) || raw.levels.length !== 4) return null;
    const def = initialMixer().levels;
    const lv = raw.levels as unknown[];
    return { levels: [0, 1, 2, 3].map(i => levelOf(lv[i]) ?? def[i] ?? 0) as unknown as MixLevels };
  },
};
