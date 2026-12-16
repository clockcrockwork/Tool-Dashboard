import { describe, expect, it } from 'vitest';
import { colIndex, HEAT_CELLS, parseManual, parseRatio, readNum, tablePoints, toGrid, toParts, toSeries, POINTS_MAX } from './series';
import { lineD, lineHead, pieOf, PIE_SRC, ratioDonut } from './charts';

describe('手入力の値（P4a）', () => {
  it('「ラベル 値」をカンマ・読点・改行で区切る。ラベルを省くと番号', () => {
    expect(parseManual('月 3.5, 火 4、水 2.5\n木 5').points).toEqual([
      { label: '月', v: 3.5 }, { label: '火', v: 4 }, { label: '水', v: 2.5 }, { label: '木', v: 5 },
    ]);
    expect(parseManual('3, 4, 5').points.map(p => p.label)).toEqual(['1', '2', '3']);
  });
  it('桁区切りの 1,284 は1つの数。全角の数字・コロン・％も読む', () => {
    expect(parseManual('訪問 1,284, 先月 1,100').points).toEqual([{ label: '訪問', v: 1284 }, { label: '先月', v: 1100 }]);
    expect(parseManual('Ａ：３．５').points).toEqual([{ label: 'Ａ', v: 3.5 }]);
    expect(parseManual('達成率 80%').points).toEqual([{ label: '達成率', v: 80 }]);
    expect(parseManual('赤字 －２').points).toEqual([{ label: '赤字', v: -2 }]);
  });
  it('読めない項目は番号で返し、点にしない（作り足さない）', () => {
    expect(parseManual('月 3, 火, 水 x, 木 4')).toEqual({ points: [{ label: '月', v: 3 }, { label: '木', v: 4 }], bad: [2, 3] });
    expect(parseManual('   ')).toEqual({ points: [], bad: [] });
  });
  it('値を読み違えない書き方だけ読む（レビュー #44）', () => {
    const one = (t: string) => parseManual(t).points[0]?.v ?? null;
    expect(one('.5')).toBe(0.5);
    expect(one('ー3')).toBe(-3);
    expect(one('月 -2')).toBe(-2);
    expect(one('月3.5')).toBe(3.5);
    expect(parseManual('コーヒー3').points).toEqual([{ label: 'コーヒー', v: 3 }]);
    expect(parseManual('Q1 15').points).toEqual([{ label: 'Q1', v: 15 }]);
    // 区切りなしで英数字・記号に続く数は、ラベルの一部か読み違いか分からないので読まない
    for (const t of ['1e5', '3-4', '0x10', 'Q15', '1.2.3', 'a-5']) expect(parseManual(t)).toEqual({ points: [], bad: [1] });
    // 区切りがあっても、範囲・符号の記号で終わるラベルは読まない（`3 - 4` を「3 -」と 4 にしない）.
    for (const t of ['3 - 4', '1〜 5', 'a ~ 2', '月 + 3']) expect(parseManual(t)).toEqual({ points: [], bad: [1] });
    expect(parseManual('A: -3').points).toEqual([{ label: 'A', v: -3 }]);
  });
  it('readNum は数だけ', () => {
    expect(readNum('1e3')).toBe(1000);
    expect(readNum('12a')).toBeNull();
    expect(readNum('')).toBeNull();
  });
});

describe('表から（P4a）', () => {
  const rows = [['品目', '数量', '単価'], ['りんご', '3', '120'], ['みかん', '', '80'], ['ぶどう', 'たくさん', '450'], ['', '2', '']];
  it('見出しに固定した行は読まず、ラベルは A 列。空の値は飛ばし、数でないセルは数える', () => {
    expect(tablePoints(rows, 1, 1)).toEqual({ points: [{ label: 'りんご', v: 3 }, { label: '2', v: 2 }], skipped: 1 });
    expect(tablePoints(rows, 1, 2).points.map(p => p.v)).toEqual([120, 80, 450]);
    expect(tablePoints(rows, 0, 9)).toEqual({ points: [], skipped: 0 });
  });
  it('列の名前', () => {
    expect([colIndex('A'), colIndex('b'), colIndex('Ｃ'), colIndex('AA'), colIndex('1'), colIndex('AAA')]).toEqual([0, 1, 2, 26, null, null]);
  });
});

describe('値の形', () => {
  const pts = (vs: number[]) => vs.map((v, i) => ({ label: String(i), v }));
  it('棒・折れ線は新しい方から60点', () => {
    expect(toSeries(pts(Array.from({ length: 70 }, (_, i) => i))).points).toHaveLength(POINTS_MAX);
    expect(toSeries(pts(Array.from({ length: 70 }, (_, i) => i))).points[0]?.v).toBe(10);
  });
  it('円は0以下を除き、4つ以上なら大きい2つと「その他」（並びは元の順）', () => {
    expect(toParts([{ label: 'a', v: 1 }, { label: 'b', v: 5 }, { label: 'c', v: 0 }, { label: 'd', v: 3 }, { label: 'e', v: 2 }]).items)
      .toEqual([{ label: 'b', v: 5 }, { label: 'd', v: 3 }, { label: 'その他', v: 3 }]);
    expect(toParts([{ label: 'a', v: 1 }, { label: 'b', v: -1 }]).items).toEqual([{ label: 'a', v: 1 }]);
  });
  it('ヒートマップは最大値を3とした4段、140マスまで', () => {
    expect(toGrid(pts([0, 1, 2, 3, 6, -1])).levels).toEqual([0, 1, 1, 2, 3, 0]);
    expect(toGrid(pts(new Array(200).fill(1) as number[])).levels).toHaveLength(HEAT_CELLS);
    expect(toGrid(pts([0, 0])).levels).toEqual([0, 0]);
  });
  it('ドーナツの手入力', () => {
    expect(parseRatio('3/8')).toEqual({ done: 3, total: 8 });
    expect(parseRatio('３／８')).toEqual({ done: 3, total: 8 });
    expect(parseRatio('8 8')).toEqual({ done: 8, total: 8 });
    expect(parseRatio('9 8')).toBeNull(); // 済みが全部より多いのは打ち間違い（丸めない、レビュー #44）
    expect(parseRatio('3/0')).toBeNull();
    expect(parseRatio('abc')).toBeNull();
    expect(ratioDonut(1, 4)).toEqual({ dash: '59.69 238.76', text: '1/4' });
  });
});

describe('表示の計算', () => {
  it('円の見本は今までと同じ区切り（45%・75%）', () => {
    const v = pieOf(PIE_SRC);
    expect([v.p1, v.p2]).toEqual(['45%', '75%']);
    expect(v.aria).toBe('仕事45% 学習30% 休憩25%');
  });
  it('円の項目が1つ・2つなら残りの色は使わない', () => {
    expect(pieOf([{ label: 'a', v: 2 }])).toMatchObject({ p1: '100%', p2: '100%' });
    expect(pieOf([{ label: 'a', v: 1 }, { label: 'b', v: 3 }])).toMatchObject({ p1: '25%', p2: '100%' });
  });
  it('折れ線の見出しは最後の値と1つ前との比', () => {
    expect(lineHead([{ label: 'a', v: 100 }, { label: 'b', v: 1250 }])).toEqual({ value: '1,250', delta: '+1150%' });
    expect(lineHead([{ label: 'a', v: 80 }, { label: 'b', v: 60 }])).toEqual({ value: '60', delta: '−25%' });
    expect(lineHead([{ label: 'a', v: 0 }, { label: 'b', v: 5 }]).delta).toBe('');
    expect(lineHead([])).toEqual({ value: '', delta: '' });
  });
  it('折れ線: 値が1つなら横一直線、どれも同じなら真ん中', () => {
    expect(lineD([5])).toBe('M0.0 21.0 L100.0 21.0');
    expect(lineD([2, 2, 2])).toBe('M0.0 21.0 L50.0 21.0 L100.0 21.0');
  });
});
