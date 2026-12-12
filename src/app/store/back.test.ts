import { describe, expect, it } from 'vitest';
import { Dashboard } from './store';
import { memoryStore } from './persist';
import { backDepth, backStep, type BackState } from './back';
import type { DialogSpec, MenuSpec, Panel } from './types';

const T0 = Date.parse('2026-11-19T10:24:36+09:00');
function dash(): Dashboard {
  const d = new Dashboard({ store: memoryStore(), dataDefs: {}, now: () => T0, setTimeout: () => 0 });
  d.ui.tour = -1;
  return d;
}
const MENU: MenuSpec = { kind: 'widget', id: 'todo', x: 0, y: 0, origin: '0 0', dock: '' };
const DLG: DialogSpec = { title: '消しますか？', msg: '', two: true, okLabel: '消す' };
const BASE: BackState = { mn: null, dlg: null, tour: -1, big: null, temp: null, ret: null, panel: 'none', devFrom: 'none', addFrom: 'none', edit: false, sel: null };

describe('backStep（仕様書 7章「重なりと戻り先」）', () => {
  it('closes the top layer: menu, dialog, tour, front view, child sheet, sheet, edit mode', () => {
    const all: BackState = { ...BASE, mn: MENU, dlg: DLG, tour: 2, big: 'memo', panel: 'help', edit: true, sel: 'todo' };
    const layers: string[] = [];
    let s = all;
    for (let r = backStep(s); r; r = backStep(s)) { layers.push(r.layer); s = { ...s, ...r.next }; }
    expect(layers).toEqual(['menu', 'dialog', 'tour', 'front', 'sheet', 'sheet', 'edit']);
    expect(s).toMatchObject({ mn: null, dlg: null, tour: -1, big: null, panel: 'none', edit: false, sel: null });
  });
  it('a child sheet goes to its parent', () => {
    expect(backStep({ ...BASE, panel: 'help' })?.next).toEqual({ panel: 'global' });
    expect(backStep({ ...BASE, panel: 'devices', devFrom: 'global' })?.next).toEqual({ panel: 'global' });
    expect(backStep({ ...BASE, panel: 'devices', devFrom: 'share' })?.next).toEqual({ panel: 'none' });
    expect(backStep({ ...BASE, panel: 'add', addFrom: 'index' })?.next).toEqual({ panel: 'index' });
    expect(backStep({ ...BASE, panel: 'add', addFrom: 'edit' })?.next).toEqual({ panel: 'none' });
  });
  it('a temporary use goes back to the sheet it was opened from', () => {
    expect(backStep({ ...BASE, big: 'calc', temp: 'calc', ret: 'add' })?.next).toEqual({ big: null, temp: null, ret: null, panel: 'add' });
    expect(backStep({ ...BASE, big: 'memo', panel: 'none' })?.next).toEqual({ big: null, temp: null, ret: null, panel: 'none' });
  });
  it('nothing is open on the board itself', () => {
    expect(backStep(BASE)).toBeNull();
    expect(backDepth(BASE)).toBe(0);
  });
});

describe('backDepth = the number of Dashboard.back() to the board (each one history entry)', () => {
  const panels: Panel[] = ['none', 'global', 'index', 'add', 'widget', 'help', 'devices'];
  const cases: BackState[] = [];
  for (const panel of panels)
    for (const edit of [false, true])
      for (const big of [null, 'memo'])
        for (const extra of [{}, { mn: MENU }, { dlg: DLG }, { tour: 0 }, { mn: MENU, dlg: DLG, tour: 1 }])
          for (const from of [{ addFrom: 'index', devFrom: 'global' }, { addFrom: 'edit', devFrom: 'share' }] as const)
            cases.push({ ...BASE, panel, edit, big, temp: big ? 'memo' : null, ret: big ? 'add' : null, ...from, ...extra });

  it.each(cases.map((c, i) => [i, c] as const))('case %i', (_i, c) => {
    const d = dash();
    Object.assign(d.ui, c);
    const want = backDepth(d.ui);
    let n = 0;
    while (backDepth(d.ui) > 0 && n < 20) {
      const before = backDepth(d.ui);
      d.back();
      expect(backDepth(d.ui)).toBe(before - 1);
      n++;
    }
    expect(n).toBe(want);
    expect(backStep(d.ui)).toBeNull();
  });
});

describe('Dashboard.back() side effects', () => {
  it('a dialog closes as キャンセル (its onCancel, or the toast)', () => {
    const d = dash();
    let cancelled = 0;
    d.ui.dlg = { ...DLG, onCancel: () => { cancelled++; } };
    d.back();
    expect(d.ui.dlg).toBeNull();
    expect(cancelled).toBe(1);
    d.ui.dlg = DLG;
    d.back();
    expect(d.ui.toasts.at(-1)?.text).toBe('キャンセルしました');
  });
  it('the tour closes as スキップ and is remembered', () => {
    const d = dash();
    d.ui.tour = 1;
    d.g.tourDone = false;
    d.back();
    expect(d.ui.tour).toBe(-1);
    expect(d.g.tourDone).toBe(true);
  });
  it('a menu closes with its filter and anchor', () => {
    const d = dash();
    Object.assign(d.ui, { mn: MENU, mnQ: 'to', mnAt: { l: 0, t: 0, w: 0, h: 0, rw: 100, rh: 100, al: '' } });
    d.back();
    expect(d.ui).toMatchObject({ mn: null, mnQ: '', mnAt: null });
  });
});
