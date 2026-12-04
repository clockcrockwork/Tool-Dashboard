/**
 * クリップボード履歴の記録 (区画 `w:clip` の data): 保存した文字の行（新しいものが先頭）. プロトタイプの `clips`（文字の並び、
 * 保存のキー `PK()` にある）を、行ごとの ID を持つ形にした（元に戻すで「足した行だけ」を消すため）。
 * 上限は20件（仕様書 3章「保持する件数」）、1行は120文字まで（プロトタイプ `t.slice(0, 120)`）。
 */
import type { WidgetDataDef } from '../../app/store/store';
import { isNum, isObj, isStr, pickList } from '../shared/guards';

export type ClipItem = { id: number; t: string };
export type ClipData = { items: ClipItem[] };

export const CLIP_MAX = 20;
export const CLIP_LEN = 120;

/** プロトタイプ `D()` の `clips`. */
export function initialClips(): ClipData {
  return { items: ['#2f6f9f', 'https://example.com/docs', 'npm run dev', 'ありがとうございます。'].map((t, i) => ({ id: i + 1, t })) };
}

/** At most 120 characters (code points, so a pair is never split). */
export function clipText(t: string): string {
  const cs = Array.from(t);
  return cs.length > CLIP_LEN ? cs.slice(0, CLIP_LEN).join('') : t;
}

function pickItem(x: unknown): ClipItem | null {
  if (!isObj(x) || !isNum(x.id) || !Number.isInteger(x.id) || !isStr(x.t) || !x.t) return null;
  return { id: x.id, t: clipText(x.t) };
}

export const clipData: WidgetDataDef<ClipData> = {
  version: 1,
  initial: () => initialClips(),
  sanitize: (raw) => {
    if (!isObj(raw)) return null;
    const items = pickList(raw.items, pickItem, CLIP_MAX * 2);
    if (!items) return null;
    const seen = new Set<number>();
    return { items: items.filter(x => (seen.has(x.id) ? false : (seen.add(x.id), true))).slice(0, CLIP_MAX) };
  },
};
