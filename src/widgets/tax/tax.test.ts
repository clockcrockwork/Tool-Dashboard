import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { WIDGET_DATA } from '../index';
import { initialTax, taxData, type TaxData } from './data';
import { taxCalc, taxRates, taxView } from './tax';
import { taxCopy, taxSetDir, taxSetRate, taxSetValue, taxViewOf } from './actions';

const T0 = new Date(2026, 10, 19, 10, 24, 36).getTime();
const make = (): Dashboard => new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA });

describe('税込・税抜の計算（仕様書 10章）', () => {
  it('税込から戻す: 消費税 = 税込 × 税率 ÷ (100 + 税率) を丸め、税抜 = 税込 − 消費税', () => {
    expect(taxCalc('1980', 'in', 10, '切り捨て')).toEqual({ tIn: 1980, tEx: 1800, tTax: 180 });
    // 1980 × 8 ÷ 108 = 146.66…
    expect(taxCalc('1980', 'in', 8, '切り捨て')).toEqual({ tIn: 1980, tEx: 1834, tTax: 146 });
    expect(taxCalc('1980', 'in', 8, '四捨五入')).toEqual({ tIn: 1980, tEx: 1833, tTax: 147 });
    expect(taxCalc('1980', 'in', 8, '切り上げ')).toEqual({ tIn: 1980, tEx: 1833, tTax: 147 });
  });
  it('税抜から出す: 消費税 = 税抜 × 税率 ÷ 100 を丸める', () => {
    expect(taxCalc('1980', 'ex', 8, '切り捨て')).toEqual({ tIn: 2138, tEx: 1980, tTax: 158 });
    expect(taxCalc('1980', 'ex', 8, '四捨五入')).toEqual({ tIn: 2138, tEx: 1980, tTax: 158 });
    expect(taxCalc('1985', 'ex', 8, '切り上げ')).toEqual({ tIn: 2144, tEx: 1985, tTax: 159 });
    expect(taxCalc('1000', 'ex', 10, '切り捨て')).toEqual({ tIn: 1100, tEx: 1000, tTax: 100 });
  });
  it('a division that is exact in decimals is not off by one yen (1e-9 before rounding)', () => {
    // 1100 × 10 ÷ 110 = 100 exactly; 110 × 10 / 110 can come out as 9.999…
    expect(taxCalc('110', 'in', 10, '切り捨て').tTax).toBe(10);
    expect(taxCalc('1100', 'in', 10, '切り捨て').tTax).toBe(100);
  });
  it('an empty field shows dashes and has nothing to copy; unknown rounding is 切り捨て', () => {
    const v = taxView('', 'in', 0, [10, 8], '切り捨て');
    expect([v.v1, v.v2, v.v3, v.copy]).toEqual(['— 円', '— 円', '— 円（10%）', '']);
    expect(taxCalc('1980', 'in', 8, 'x').tTax).toBe(146);
  });
  it('the side not typed is the big first row; labels follow the direction', () => {
    expect(taxView('1980', 'in', 0, [10, 8], '切り捨て')).toEqual({
      rate: 10, inLabel: '税込の金額', l1: '税抜', v1: '1,800 円', l2: '税込', v2: '1,980 円', v3: '180 円（10%）',
      copy: '税込1,980円（税抜1,800円＋消費税180円、10%）',
    });
    expect(taxView('1980', 'ex', 1, [10, 8], '切り捨て')).toEqual({
      rate: 8, inLabel: '税抜の金額', l1: '税込', v1: '2,138 円', l2: '税抜', v2: '1,980 円', v3: '158 円（8%）',
      copy: '税込2,138円（税抜1,980円＋消費税158円、8%）',
    });
  });
  it('rates from the setting: comma separated, 0 ≤ r < 100, at most 4, 10 when none; a missing index uses the last', () => {
    expect(taxRates('10, 8')).toEqual([10, 8]);
    expect(taxRates('10、8 5,0')).toEqual([10, 8, 5, 0]);
    expect(taxRates('1,2,3,4,5')).toEqual([1, 2, 3, 4]);
    expect(taxRates('100, -1, abc, 7.5')).toEqual([7.5]);
    expect(taxRates('')).toEqual([10]);
    expect(taxRates(undefined)).toEqual([10]);
    expect(taxView('1000', 'ex', 3, [10, 8], '切り捨て').rate).toBe(8);
  });
});

describe('税込・税抜の記録', () => {
  it('initial = prototype tax (1980円・税込→税抜・1つ目の税率)', () => {
    expect(initialTax()).toEqual({ v: '1980', dir: 'in', rate: 0 });
  });
  it('sanitize: unknown fields dropped, bad values become the defaults', () => {
    expect(taxData.sanitize({ v: '500', dir: 'ex', rate: 1, x: 1 }, T0)).toEqual({ v: '500', dir: 'ex', rate: 1 });
    expect(taxData.sanitize({ v: 500, dir: 'up', rate: 4 }, T0)).toEqual(initialTax());
    expect(taxData.sanitize({ v: 'abc', rate: -1 }, T0)).toEqual(initialTax());
    expect(taxData.sanitize({ rate: 1.5 }, T0)).toEqual(initialTax());
    expect(taxData.sanitize('x', T0)).toBeNull();
  });
});

describe('税込・税抜の操作', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('direction, rate and amount are kept; the rate list and rounding come from the settings', () => {
    const d = make();
    taxSetDir(d, 'tax', 'ex');
    taxSetRate(d, 'tax', 1);
    taxSetRate(d, 'tax', 9);
    expect(taxSetValue(d, 'tax', '1'.repeat(13))).toBe(false);
    expect(d.dataOf<TaxData>('tax')).toEqual({ v: '1980', dir: 'ex', rate: 1 });
    expect(taxViewOf(d, 'tax').v1).toBe('2,138 円');
    d.setCfg('tax', 'round', '四捨五入');
    d.setCfg('tax', 'rates', '10');
    expect(taxViewOf(d, 'tax')).toMatchObject({ rate: 10, rates: [10], v1: '2,178 円' });
  });
  it('copy waits for the clipboard', async () => {
    const d = make();
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await expect(taxCopy(d, 'tax')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('税込1,980円（税抜1,800円＋消費税180円、10%）');
    expect(d.ui.toasts.map(t => t.text)).toEqual(['結果をコピーしました']);
    taxSetValue(d, 'tax', '');
    await expect(taxCopy(d, 'tax')).resolves.toBe(false);
    expect(writeText).toHaveBeenCalledTimes(1);
  });
});
