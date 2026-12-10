import { describe, expect, it } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { WIDGET_DATA } from '../index';
import { CALC_INIT, CALC_KEYS, calcFmt, calcKeys, calcPress, keyAria, keyClass, type CalcKey } from './calc';
import { calcOf, calcTap } from './status';

const keys = (s: string): CalcKey[] => [...s] as CalcKey[];
const show = (s: string): string => calcKeys(keys(s)).cur;

describe('電卓の計算', () => {
  it('keys, names and classes are the prototype ones', () => {
    expect(CALC_KEYS.join('')).toBe('C±%÷789×456−123+0.=');
    expect(['C', '÷', '=', '.', '7'].map(k => keyAria(k as CalcKey))).toEqual(['クリア', '割る', 'イコール', '小数点', '7']);
    expect(['+', '=', '0', '5'].map(k => keyClass(k as CalcKey).trim())).toEqual(['op', 'eq', 'k2', '']);
  });
  it('four operations, left to right (no precedence), = repeats nothing', () => {
    expect(show('12+3=')).toBe('15');
    expect(show('9−12=')).toBe('-3');
    expect(show('6×7=')).toBe('42');
    expect(show('1280÷3=')).toBe('426.6666667');
    expect(show('2+3×4=')).toBe('20');
    expect(show('2+3==')).toBe('5');
  });
  it('an operator after an operator only changes the operator', () => {
    expect(show('5+×2=')).toBe('10');
  });
  it('division by zero and overflow show 0', () => {
    expect(show('5÷0=')).toBe('0');
    expect(calcFmt(Infinity)).toBe('0');
    expect(calcFmt(NaN)).toBe('0');
  });
  it('long numbers: at most 11 typed characters, long results in exponent form', () => {
    expect(show('123456789012345')).toBe('12345678901');
    expect(show('123456789×987654321=')).toBe('1.2193e+17');
    expect(calcFmt(0.1 + 0.2)).toBe('0.3');
  });
  it('point, sign, percent and clear', () => {
    expect(show('.5')).toBe('0.5');
    expect(show('1..2')).toBe('1.2');
    expect(show('5±')).toBe('-5');
    expect(show('50%')).toBe('0.5');
    expect(calcKeys(keys('12+3C'))).toEqual(CALC_INIT);
    expect(show('007')).toBe('7');
  });
  it('a new number after = starts over', () => {
    const s = calcKeys(keys('2+3='));
    expect(calcPress(s, '4').cur).toBe('4');
    expect(calcKeys(keys('×2='), s).cur).toBe('10');
  });
});

describe('電卓の状態は保存しない', () => {
  it('is kept per placement in memory and is not in the saved sections', () => {
    const store = memoryStore();
    const d = new Dashboard({ store, dataDefs: WIDGET_DATA });
    for (const k of keys('12+3=')) calcTap(d, 'calc', k);
    expect(calcOf(d, 'calc').cur).toBe('15');
    expect(calcOf(d, 'calc#2').cur).toBe('0');
    expect(WIDGET_DATA.calc).toBeUndefined();
    expect(JSON.stringify(Object.fromEntries(store.keys().map(k => [k, store.get(k)])))).not.toContain('"cur"');
    expect(calcOf(new Dashboard({ store, dataDefs: WIDGET_DATA }), 'calc')).toEqual(CALC_INIT);
  });
});
