/**
 * 前面表示（「大きく表示」、仕様書 6章）と帯の右端の「…」（その他メニュー、仕様書 3章「その他メニュー」: 表・スクリプト・画像変換）.
 * プロトタイプ `bigOf`・`isBig`・`wm`・`wmEx`。メモ・スケッチと同じ動き。
 */
import type { Dashboard } from '../../app/store/store';
import { collapse, openWidgetMenu } from '../../app/store/overlays';

export const BIG_D = 'M4 10V4h6M20 14v6h-6';
export const SMALL_D = 'M10 4v6H4M14 20v-6h6';

/** Shown in front now (placed, or used without placing). */
export function isBig(d: Dashboard, id: string): boolean {
  return d.ui.big === id && (!d.g.off[id] || d.ui.temp === id);
}

/** 「大きく表示」/「元の大きさに戻す」. */
export function toggleBig(d: Dashboard, id: string): void {
  if (d.ui.big === id) {
    collapse(d);
    try { (document.activeElement as HTMLElement | null)?.blur?.(); } catch { /* noop */ }
  } else Object.assign(d.ui, { big: id, panel: 'none', edit: false, sel: null });
}

/** Phone: touching the code / input field opens the front view (仕様書 6章). */
export function frontOnFocus(d: Dashboard, id: string): void {
  if (!d.ui.big && d.env.width < 720) Object.assign(d.ui, { big: id, panel: 'none' });
}

/** 「…」 of the strip: the widget's その他メニュー from the button. */
export function openMore(d: Dashboard, id: string, ev: Event): void {
  const btn = ev.currentTarget instanceof HTMLElement ? ev.currentTarget : null;
  const root = btn?.closest<HTMLElement>('.dash') ?? document.querySelector<HTMLElement>('.dash');
  if (!root) return;
  openWidgetMenu(d, root, id, btn, btn);
}

export function moreOpen(d: Dashboard, id: string): boolean {
  return d.ui.mn?.kind === 'widget' && d.ui.mn.id === id;
}

/**
 * The size the widget has now (prototype `szOf`): 大きく表示 counts as 6×6, temporary use has the temporary-use size (`ts`,
 * else the default), otherwise the assigned cells (the default size when unplaced).
 */
export function sizeNow(d: Dashboard, id: string, def: Readonly<{ s: readonly [number, number]; ts?: readonly [number, number] }>): { w: number; h: number; big: boolean; tmp: boolean } {
  if (isBig(d, id)) {
    if (d.ui.temp === id) { const s = def.ts ?? def.s; return { w: s[0], h: s[1], big: true, tmp: true }; }
    return { w: 6, h: 6, big: true, tmp: false };
  }
  const pos = d.layout.value.pos[id];
  return pos ? { w: pos.w, h: pos.h, big: false, tmp: false } : { w: def.s[0], h: def.s[1], big: false, tmp: false };
}
