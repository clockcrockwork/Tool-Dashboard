import { describe, expect, it } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { WIDGET_DATA } from '../index';
import { CV_INIT, CV_INPUT_MAX, convertView, cvSetCat, cvSetInput, cvSwap, isCvCat, type CvState } from './convert';
import { cvOf, cvUpdate } from './status';

const at = (cat: CvState['cat'], input: string, rev = false): string => convertView({ cat, input, rev }).out;

describe('単位換算', () => {
  it('prototype initial: 10 km = 6.21371 mi', () => {
    expect(convertView(CV_INIT)).toEqual({ from: 'km', to: 'mi', out: '6.21371' });
  });
  it('each category both ways, 6 significant digits', () => {
    expect([at('len', '1', true), at('wt', '1'), at('wt', '1', true), at('data', '1'), at('data', '512', true)]).toEqual(['1.60934', '2.20462', '0.453593', '1024', '0.5']);
    expect([at('temp', '100'), at('temp', '-40'), at('temp', '212', true), at('temp', '0')]).toEqual(['212', '-40', '100', '32']);
    expect(at('len', '123456789')).toBe('76712500');
  });
  it('not a number shows –', () => {
    expect([at('len', ''), at('len', 'abc'), at('len', '-')]).toEqual(['–', '–', '–']);
  });
  it('swap turns the units around; a new category starts from its first unit', () => {
    const s = cvSwap(CV_INIT);
    expect(convertView(s)).toMatchObject({ from: 'mi', to: 'km' });
    expect(cvSetCat(s, 'temp')).toEqual({ cat: 'temp', input: '10', rev: false });
    expect(cvSetInput(CV_INIT, '9'.repeat(40)).input).toHaveLength(CV_INPUT_MAX);
    expect([isCvCat('wt'), isCvCat('time')]).toEqual([true, false]);
  });
  it('the state is kept per placement in memory only (not saved)', () => {
    const store = memoryStore();
    const d = new Dashboard({ store, dataDefs: WIDGET_DATA });
    cvUpdate(d, 'convert', x => cvSetCat(x, 'wt'));
    expect(cvOf(d, 'convert').cat).toBe('wt');
    expect(cvOf(d, 'convert#2')).toEqual(CV_INIT);
    expect(WIDGET_DATA.convert).toBeUndefined();
    expect(cvOf(new Dashboard({ store, dataDefs: WIDGET_DATA }), 'convert')).toEqual(CV_INIT);
  });
});
