import { describe, expect, it } from 'vitest';
import { barColsOf, barSum, donutOf, heatLevels, lineArea, lineD, sampleBar } from './charts';

describe('データ表示の見本（プロトタイプの値と式）', () => {
  it('棒グラフ: 月曜始まり、今日（2026-11-19 木）の棒だけ on、合計 24.5h', () => {
    const s = sampleBar(new Date(2026, 10, 19, 10, 24, 36));
    const cols = barColsOf(s.points, s.on, 'h');
    expect(cols.map(c => c.l)).toEqual(['月', '火', '水', '木', '金', '土', '日']);
    expect(cols.filter(c => c.on).map(c => c.l)).toEqual(['木']);
    expect(cols[3]?.h).toBe('100%');
    expect(cols[0]?.tip).toBe('月 3.5h');
    expect(barSum(s.points)).toBe('24.5');
  });
  it('折れ線: 12点を 0〜100 に並べ、面は下を閉じる', () => {
    expect(lineD().startsWith('M0.0 36.0 L9.1 30.8')).toBe(true);
    expect(lineD().endsWith('L100.0 6.0')).toBe(true);
    expect(lineArea().endsWith(' L100 40 L0 40 Z')).toBe(true);
  });
  it('ヒートマップ: 140マス、濃さは 0〜3 で毎回同じ', () => {
    const a = heatLevels();
    expect(a).toHaveLength(140);
    expect(a).toEqual(heatLevels());
    expect(new Set(a)).toEqual(new Set([0, 1, 2, 3]));
  });
  it('ドーナツ: TODO の済み/全部。空なら 0/0', () => {
    expect(donutOf([{ done: true }, { done: false }, { done: false }, { done: true }])).toEqual({ dash: '119.38 238.76', text: '2/4' });
    expect(donutOf([])).toEqual({ dash: '0 238.76', text: '0/0' });
  });
});
