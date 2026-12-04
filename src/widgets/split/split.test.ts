import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore, widgetKey } from '../../app/store/persist';
import { WIDGET_DATA } from '../index';
import { COPY_FAILED } from '../../app/store/copy';
import { amountInput, initialSplit, splitData, type SplitData } from './data';
import { SPLIT_EMPTY, splitMode, splitStep, splitView, yen } from './split';
import { splitBy, splitCopy, splitSetN, splitSetTotal, splitSetUnit } from './actions';

const T0 = new Date(2026, 10, 19, 10, 24, 36).getTime();
const make = (store = memoryStore()): Dashboard => new Dashboard({ store, dataDefs: WIDGET_DATA });

describe('割り勘の計算（仕様書 10章）', () => {
  it('多めに集める: rounds each share up to the unit and says how much is left over', () => {
    expect(splitView('12800', 3, 100, '多めに集める')).toEqual({
      each: '4,300', note: '3人で12,900円・100円多く集まります', copy: '合計12,800円／3人：1人4,300円',
    });
    // 仕様書の例「3人で12,900円・100円多く集まります」（2026-11-30 に直した例）の形（4人・1000円単位で 12,800 円なら 4人で16,000円・3,200円）.
    expect(splitView('12800', 4, 1000, '多めに集める').note).toBe('4人で16,000円・3,200円多く集まります');
    expect(splitView('12801', 4, 100, '多めに集める').note).toBe('4人で13,200円・399円多く集まります');
  });
  it('幹事が払う: rounds each share down; the organiser pays the rest (仕様書の例 12,800円・3人)', () => {
    expect(splitView('12800', 3, 100, '幹事が払う')).toEqual({
      each: '4,200', note: '幹事は4,400円（200円多く払う）', copy: '合計12,800円／3人：1人4,200円、幹事4,400円',
    });
  });
  it('exact splits say so (prototype initial: 12,800円・4人)', () => {
    expect(splitView('12800', 4, 100, '多めに集める')).toEqual({ each: '3,200', note: '4人でちょうど12,800円', copy: '合計12,800円／4人：1人3,200円' });
    expect(splitView('12800', 4, 100, '幹事が払う')).toEqual({ each: '3,200', note: '4人でちょうど12,800円', copy: '合計12,800円／4人：1人3,200円' });
  });
  it('units 1・10・1000, one person, fractions of a yen dropped', () => {
    expect(splitView('1000', 3, 1, '多めに集める').note).toBe('3人で1,002円・2円多く集まります');
    expect(splitView('1000', 3, 10, '幹事が払う').note).toBe('幹事は340円（10円多く払う）');
    expect(splitView('999.9', 1, 100, '多めに集める')).toEqual({ each: '1,000', note: '1人で1,000円・1円多く集まります', copy: '合計999円／1人：1人1,000円' });
  });
  it('no amount: asks for one and has nothing to copy', () => {
    for (const t of ['', '0', 'abc']) expect(splitView(t, 4, 100, '多めに集める')).toEqual({ each: '—', note: SPLIT_EMPTY, copy: '' });
  });
  it('helpers: mode, yen, people 1…99', () => {
    expect([splitMode('幹事が払う'), splitMode('x'), splitMode(undefined)]).toEqual(['幹事が払う', '多めに集める', '多めに集める']);
    expect([yen(1234567), yen(NaN)]).toEqual(['1,234,567', '—']);
    expect([splitStep(1, -1), splitStep(99, 1), splitStep(4, 10), splitStep(95, 10), splitStep(5, -10)]).toEqual([1, 99, 14, 99, 1]);
  });
});

describe('割り勘の記録', () => {
  it('initial = prototype split (12800円・4人・100円)', () => {
    expect(initialSplit()).toEqual({ total: '12800', n: 4, unit: 100 });
  });
  it('sanitize: unknown fields dropped, bad values become the defaults', () => {
    expect(splitData.sanitize({ total: '5000', n: 3, unit: 10, extra: 1 }, T0)).toEqual({ total: '5000', n: 3, unit: 10 });
    expect(splitData.sanitize({ total: 5000, n: 0, unit: 50 }, T0)).toEqual(initialSplit());
    expect(splitData.sanitize({ total: '-1', n: 100, unit: '100' }, T0)).toEqual(initialSplit());
    expect(splitData.sanitize({ total: '1'.repeat(13), n: 2.5 }, T0)).toEqual(initialSplit());
    expect(splitData.sanitize({ total: '' }, T0)).toEqual({ ...initialSplit(), total: '' });
    expect(splitData.sanitize(null, T0)).toBeNull();
    expect(splitData.sanitize([], T0)).toBeNull();
  });
  it('the amount field: plain amounts kept, other numbers made plain, non-numbers cleared, too long refused', () => {
    expect([amountInput('12800'), amountInput('1e4'), amountInput('-5'), amountInput(''), amountInput('1'.repeat(13))]).toEqual(['12800', '10000', '', '', null]);
  });
});

describe('割り勘の操作', () => {
  beforeEach(() => { vi.useFakeTimers({ now: T0 }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('inputs are saved in the placement section and come back', async () => {
    const store = memoryStore();
    const d = make(store);
    const stop = d.start();
    expect(splitSetTotal(d, 'split', '9000')).toBe(true);
    splitBy(d, 'split', -1);
    splitSetUnit(d, 'split', 1000);
    expect(splitSetN(d, 'split', '0')).toBe(false);
    expect(splitSetN(d, 'split', '100')).toBe(false);
    expect(splitSetTotal(d, 'split', '1'.repeat(13))).toBe(false);
    await vi.runOnlyPendingTimersAsync();
    expect((JSON.parse(store.get(widgetKey('split')) ?? '{}') as { data: SplitData }).data).toEqual({ total: '9000', n: 3, unit: 1000 });
    stop();
    const d2 = make(store);
    expect(d2.dataOf<SplitData>('split')).toEqual({ total: '9000', n: 3, unit: 1000 });
  });
  it('stepper keeps 1…99', () => {
    const d = make();
    splitBy(d, 'split', -10);
    expect(d.dataOf<SplitData>('split').n).toBe(1);
    splitBy(d, 'split', 200);
    expect(d.dataOf<SplitData>('split').n).toBe(99);
  });
  it('copy says 「結果をコピーしました」 only after the clipboard took the text', async () => {
    const d = make();
    d.setCfg('split', 'mode', '幹事が払う');
    splitSetN(d, 'split', '3');
    let done: (() => void) | undefined;
    const writeText = vi.fn(() => new Promise<void>(r => { done = r; }));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const p = splitCopy(d, 'split');
    expect(writeText).toHaveBeenCalledWith('合計12,800円／3人：1人4,200円、幹事4,400円');
    expect(d.ui.toasts).toHaveLength(0);
    done?.();
    await expect(p).resolves.toBe(true);
    expect(d.ui.toasts.map(t => t.text)).toEqual(['結果をコピーしました']);
  });
  it('a refused or missing clipboard is not called a success; no amount copies nothing', async () => {
    const d = make();
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
    await expect(splitCopy(d, 'split')).resolves.toBe(false);
    vi.stubGlobal('navigator', {});
    await expect(splitCopy(d, 'split')).resolves.toBe(false);
    expect(d.ui.toasts.map(t => t.text)).toEqual([COPY_FAILED, COPY_FAILED]);
    splitSetTotal(d, 'split', '');
    await expect(splitCopy(d, 'split')).resolves.toBe(false);
    expect(d.ui.toasts).toHaveLength(2);
  });
});
