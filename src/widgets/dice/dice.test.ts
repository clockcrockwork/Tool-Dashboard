import { describe, expect, it } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { WIDGET_DATA } from '../index';
import { DICE_FIRST, diceView, rollDie, sidesOf, type RandomWords } from './dice';
import { diceOf, rollDice } from './status';

const make = (store = memoryStore()): Dashboard => new Dashboard({ store, dataDefs: WIDGET_DATA });
/** Gives the words in turn. */
const seq = (...xs: number[]): RandomWords => () => Uint32Array.of(xs.shift() ?? 0);

describe('サイコロの計算', () => {
  it('maps a random word to 1…sides', () => {
    expect(rollDie(6, seq(0))).toBe(1);
    expect(rollDie(6, seq(5))).toBe(6);
    expect(rollDie(20, seq(39))).toBe(20);
    expect(rollDie(10, seq(0xffff_fff9 - 6))).toBeGreaterThanOrEqual(1);
  });
  it('draws again past the largest multiple (no bias)', () => {
    const lim = Math.floor(0x1_0000_0000 / 6) * 6;
    expect(rollDie(6, seq(lim, lim + 1, 2))).toBe(3);
  });
  it('uses crypto.getRandomValues by default and stays in range', () => {
    for (const s of [6, 10, 20]) for (let i = 0; i < 200; i++) { const n = rollDie(s); expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(s); }
  });
  it('setting and face', () => {
    expect([sidesOf('6'), sidesOf('10'), sidesOf('20'), sidesOf('7'), sidesOf(undefined)]).toEqual([6, 10, 20, 6, 6]);
    expect(diceView(DICE_FIRST, 6)).toEqual({ n: 4, label: 'd6' });
    expect(diceView(17, 10)).toEqual({ n: 10, label: 'd10' });
  });
});

describe('サイコロの出目（保存しない）', () => {
  it('follows the placement setting; the face is not saved and a reload shows 4 again', () => {
    const store = memoryStore();
    const d = make(store);
    d.setCfg('dice', 'sides', '20');
    expect(rollDice(d, 'dice', seq(18))).toBe(19);
    expect(diceOf(d, 'dice')).toBe(19);
    expect(diceOf(make(store), 'dice')).toBe(DICE_FIRST);
    expect(WIDGET_DATA.dice).toBeUndefined();
  });
});
