/** Opening a select menu from a sheet button; the overlays layer draws and places it. */
import { openSelectMenu } from '../../store/overlays';
import { pickPlacement } from '../../store/sheets';
import type { Dashboard } from '../../store/store';

export function openSel(d: Dashboard, key: string, label: string, e: Event): void {
  const btn = (e.target as Element | null)?.closest<HTMLElement>('button') ?? null;
  const root = btn?.closest<HTMLElement>('.dash') ?? document.querySelector<HTMLElement>('.dash');
  if (root) openSelectMenu(d, root, key, label, btn);
}

/**
 * 「どれに」 (P3e): `then` gets the placement of `kind` to use; with two or more on the boards, a menu at the pressed button
 * asks which (named 「メモ」「メモ 2」…). `label` names the menu (「送るメモ」).
 */
export function choosePlacement(d: Dashboard, kind: string, label: string, e: Event, then: (id: string) => void): void {
  pickPlacement(d, kind, key => { openSel(d, key, label, e); }, then);
}
