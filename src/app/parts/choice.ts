/**
 * 選択の並び（`SegChoice`）にするか、選択メニュー（`SelectButton`）にするか（P5b、実装ガイド 9章「部品の直し」）.
 * 数（4個まで）だけでなく、並びがシートの幅に入るかでも決める。測らずに文字数から見積もる: 描いてから変えると、開くたびに
 * 形が変わって見え、開くたびに測ることにもなる（docs/lgd/idle.md）。
 */
export const SEG_MAX = 4;
/** 並びが使える幅: 幅 320px の端末のシートの内側（320 − 左右の余白 16 − シートの内側の余白 36）。広い画面のシート（324px）は 288. */
export const SEG_WIDTH = 268;

/** `.sg` の並びの幅の見積もり（px）: 文字は `--fs-b`（14px）で全角 14・半角 8.4、ボタンごとに左右 13px、最小 44px. */
export function segWidth(labels: readonly string[]): number {
  const text = (s: string): number => [...s].reduce((a, c) => a + ((c.codePointAt(0) ?? 0) < 0x100 ? 8.4 : 14), 0);
  return labels.reduce((a, s) => a + Math.max(44, 26 + text(s)), 0);
}

export function choiceAsMenu(labels: readonly string[]): boolean {
  return labels.length > SEG_MAX || segWidth(labels) > SEG_WIDTH;
}
