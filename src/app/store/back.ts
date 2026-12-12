/**
 * 「戻る」の1段（仕様書 7章「重なりと戻り先」）. One pure step shared by `Dashboard.back()` (Esc, the on-screen 「‹」) and
 * the browser / phone back (`shell/history.ts`), so both close the same layer and the history can count the layers.
 *
 * Layers from the top: メニュー → ダイアログ（キャンセル扱い）→ 最初の案内（スキップ扱い）→ 前面表示・一時利用（一時利用なら開く前の
 * シートへ）→ 子のシート（操作ヒント・端末をつなぐ・一覧から開いた追加 → 親のシート）→ シート → 編集モード.
 */
import type { UiState } from './types';

/** The part of the UI state the back steps read and write. */
export type BackState = Pick<UiState, 'mn' | 'dlg' | 'tour' | 'big' | 'temp' | 'ret' | 'panel' | 'devFrom' | 'addFrom' | 'edit' | 'sel'>;

/** Which layer a step closes. `dialog` and `tour` have side effects the store adds (キャンセルの知らせ、案内を見終えた印). */
export type BackLayer = 'menu' | 'dialog' | 'tour' | 'front' | 'sheet' | 'edit';

export type BackStep = { layer: BackLayer; next: Partial<BackState> };

/** The step 「戻る」 takes from `u`, or null when nothing is open (the board itself). */
export function backStep(u: BackState): BackStep | null {
  if (u.mn) return { layer: 'menu', next: { mn: null } };
  if (u.dlg) return { layer: 'dialog', next: { dlg: null } };
  if (u.tour >= 0) return { layer: 'tour', next: { tour: -1 } };
  if (u.big) return { layer: 'front', next: { big: null, temp: null, ret: null, panel: u.temp && u.ret ? u.ret : u.panel } };
  if (u.panel === 'help') return { layer: 'sheet', next: { panel: 'global' } };
  if (u.panel === 'devices') return { layer: 'sheet', next: { panel: u.devFrom === 'global' ? 'global' : 'none' } };
  if (u.panel === 'add') return { layer: 'sheet', next: { panel: u.addFrom === 'index' ? 'index' : 'none' } };
  if (u.panel !== 'none') return { layer: 'sheet', next: { panel: 'none', sel: null } };
  if (u.edit) return { layer: 'edit', next: { edit: false, sel: null } };
  return null;
}

/** How many 「戻る」 reach the board: the number of open layers (each one history entry, `shell/history.ts`). */
export function backDepth(u: BackState): number {
  let s: BackState = { ...u };
  let n = 0;
  // Every step closes one layer and none opens one, so this ends; the bound only guards against a future mistake.
  for (let r = backStep(s); r && n < 16; r = backStep(s)) {
    s = { ...s, ...r.next };
    n++;
  }
  return n;
}
