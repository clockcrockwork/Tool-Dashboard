/**
 * スライドショーの計算 (prototype `slideBg`, `slides`, `slideTo`, `slideStatus`, `slidePauseLabel`, `slidePauseD` in
 * `renderVals()` / `xVals()`, and the auto advance in `tick()`). 見本の4枚（色の面と番号）。今のスライドは保存しない（status.ts）。
 * 自動再生（設定 `auto`）と間隔（設定 `sec`、2〜10秒）は利用者の設定（保存する）。
 */
import { p2 } from '../shared/time';

export const SLIDE_COUNT = 4;

const mix = (v: string, p: number): string => 'color-mix(in oklab, var(' + v + ') ' + String(p) + '%, transparent)';
/** The four sample faces (prototype `slideBg`). */
export const SLIDE_BG: readonly string[] = [
  'radial-gradient(circle at 28% 34%, ' + mix('--a1', 60) + ', transparent 58%), var(--fill)',
  'linear-gradient(160deg, ' + mix('--a2', 60) + ', transparent 72%), var(--fill)',
  'repeating-linear-gradient(45deg, var(--fill2) 0 14px, transparent 14px 28px)',
  'radial-gradient(circle at 72% 70%, ' + mix('--a2', 50) + ', transparent 55%), radial-gradient(circle at 24% 24%, ' + mix('--a1', 50) + ', transparent 55%), var(--fill)',
];

export type SlideRow = { bg: string; n: string; label: string; cls: string };

export function slideRows(cur: number): SlideRow[] {
  return SLIDE_BG.map((bg, i) => ({ bg, n: p2(i + 1), label: String(i + 1) + ' / ' + String(SLIDE_COUNT), cls: i === cur ? 'on' : '' }));
}

/** The slide `delta` away, wrapping around (prototype `(slide + d + 4) % 4`). */
export function slideStep(cur: number, delta: number): number {
  return (((cur + delta) % SLIDE_COUNT) + SLIDE_COUNT) % SLIDE_COUNT;
}

/** The slide under a scroll position (prototype `slideScroll`). */
export function slideAt(scrollLeft: number, width: number): number {
  if (!(width > 0)) return 0;
  return Math.max(0, Math.min(SLIDE_COUNT - 1, Math.round(scrollLeft / width)));
}

/** 間隔 in seconds (2–10, default 4). */
export function slideSec(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 2 && n <= 10 ? n : 4;
}

/** The pause button and the status line. */
export function slideView(cur: number, auto: boolean): { pauseLabel: string; pauseD: string; status: string } {
  return {
    pauseLabel: auto ? 'スライドの自動再生を一時停止' : 'スライドを自動再生',
    pauseD: auto ? 'M8 5v14M16 5v14' : 'M8 5.5v13l11-6.5z',
    status: 'スライド ' + String(cur + 1) + ' / ' + String(SLIDE_COUNT),
  };
}
