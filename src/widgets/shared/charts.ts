/**
 * データ表示の計算と見本. プロトタイプ（Main.dc.html の script 4400〜4492 行・6018〜6025 行）の値と式を移し、P4a で値の形
 * （`Point` の並び）から計算できるようにした（docs/lgd/p4.md「P4a データ表示の入れ方」）。見本の値を渡すと、今までと同じ結果になる。
 * 見本（設定「データ」が見本）は外へ取りに行かない。ドーナツの既定は見本ではなく TODO の記録（最初の配置 `todo`）の「済み / 全部」。
 */
import type { Point } from './feed';

/** 曜日（日曜始まり、プロトタイプ `dows`）. */
const DOWS = ['日', '月', '火', '水', '木', '金', '土'] as const;

/** 表示する数（小数は2桁まで、3桁ごとの区切り）. 見本の小さな数は `String(v)` と同じ. */
export function fmtNum(v: number): string {
  return v.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
}

// ----- 棒グラフ

/** 棒グラフ「集中時間」の見本: 月〜日の時間（h）. */
export const BAR_SRC: readonly number[] = [3.5, 4, 2.5, 5, 4.5, 1.5, 3.5];

export type BarCol = Readonly<{ tip: string; h: string; l: string; on: boolean }>;

/** 棒の高さ（最大の値を 100%。0 以下は高さ 0）と、`on` の棒だけ強い色. */
export function barColsOf(points: readonly Point[], on: number, unit: string): BarCol[] {
  const max = Math.max(0, ...points.map(p => p.v));
  return points.map((p, i) => ({ tip: p.label + ' ' + fmtNum(p.v) + unit, h: String(max > 0 ? Math.max(0, p.v) / max * 100 : 0) + '%', l: p.label, on: i === on }));
}
export const barSum = (points: readonly Point[]): string => fmtNum(points.reduce((a, p) => a + p.v, 0));

/** 見本の7本（月曜始まり）と今日の棒（プロトタイプ `todayIdx = (getDay() + 6) % 7`）. */
export function sampleBar(now: Date): { points: Point[]; on: number } {
  return { points: BAR_SRC.map((v, i) => ({ label: DOWS[(i + 1) % 7] ?? '', v })), on: (now.getDay() + 6) % 7 };
}

// ----- 折れ線グラフ

/** 折れ線グラフ「訪問」の見本: 12点。見出しの数と増減も見本（プロトタイプの文字のまま）. */
export const LINE_SRC: readonly number[] = [32, 40, 36, 48, 44, 58, 52, 61, 57, 70, 66, 78];
export const LINE_SAMPLE_HEAD = { value: '1,284', delta: '+12%' } as const;

/**
 * viewBox 0 0 100 40 の線（プロトタイプ `lineD`: 最小の値を下 36、最大を上 6）. 値が1つなら横一直線、どれも同じなら真ん中.
 */
export function lineD(src: readonly number[] = LINE_SRC): string {
  const vs = src.length === 1 ? [src[0] ?? 0, src[0] ?? 0] : src;
  const lo = Math.min(...vs), span = Math.max(...vs) - lo;
  return vs.map((v, i) => (i ? 'L' : 'M') + (i / (vs.length - 1) * 100).toFixed(1) + ' ' + (span > 0 ? 36 - (v - lo) / span * 30 : 21).toFixed(1)).join(' ');
}
export const lineArea = (src: readonly number[] = LINE_SRC): string => lineD(src) + ' L100 40 L0 40 Z';

/** 見出しの数（最後の値）と増減（1つ前との比。前が 0 か無ければ空）. */
export function lineHead(points: readonly Point[]): { value: string; delta: string } {
  const last = points[points.length - 1], prev = points[points.length - 2];
  if (!last) return { value: '', delta: '' };
  const pct = prev && prev.v !== 0 ? Math.round((last.v - prev.v) / Math.abs(prev.v) * 100) : null;
  return { value: fmtNum(last.v), delta: pct === null ? '' : (pct > 0 ? '+' : pct < 0 ? '−' : '±') + String(Math.abs(pct)) + '%' };
}

// ----- 円グラフ

/** 円グラフの見本: 仕事45%・学習30%・休憩25%. */
export const PIE_SRC: readonly Point[] = [{ label: '仕事', v: 45 }, { label: '学習', v: 30 }, { label: '休憩', v: 25 }];

export type PieView = Readonly<{
  /** 1つ目・2つ目の終わり（`conic-gradient` の区切り）. */
  p1: string; p2: string;
  rows: readonly Readonly<{ label: string; pct: string; n: number }>[];
  aria: string;
}>;

/** 3つまでの項目（`toParts` で詰めたもの）を割合に. 色は並び順に c1・c2・fill2. */
export function pieOf(items: readonly Point[]): PieView {
  const sum = items.reduce((a, p) => a + Math.max(0, p.v), 0);
  const pct = items.map(p => (sum > 0 ? Math.max(0, p.v) / sum * 100 : 0));
  const p1 = pct[0] ?? 0, p2 = p1 + (pct[1] ?? 0);
  const rows = items.slice(0, 3).map((p, i) => ({ label: p.label, pct: String(Math.round(pct[i] ?? 0)), n: i + 1 }));
  return {
    p1: String(items.length > 1 ? p1 : 100) + '%', p2: String(items.length > 2 ? p2 : 100) + '%',
    rows, aria: rows.map(r => r.label + r.pct + '%').join(' '),
  };
}

// ----- ヒートマップ

/** ヒートマップ「直近20週の活動量」の見本: 140マスの濃さ 0〜3（プロトタイプ `_heat`、決まった式で毎回同じ）. */
export function heatLevels(): number[] {
  const out: number[] = [];
  for (let i = 0; i < 140; i++) {
    const v = (i * 7919 + (i % 7) * 131) % 17;
    out.push(v < 6 ? 0 : v < 11 ? 1 : v < 15 ? 2 : 3);
  }
  return out;
}
export const HEAT_COLORS = ['var(--fill)', 'color-mix(in oklab, var(--c1) 32%, transparent)', 'color-mix(in oklab, var(--c1) 64%, transparent)', 'var(--c1)'] as const;

// ----- ドーナツ

/** ドーナツ: 済みの割合と「済み/全部」（全部が 0 なら 0）. 円周 2π×38 = 238.76. */
export function ratioDonut(done: number, total: number): { dash: string; text: string } {
  const ratio = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  return { dash: String(ratio * 238.76) + ' 238.76', text: fmtNum(done) + '/' + fmtNum(total) };
}

/** TODO の「済み / 全部」（プロトタイプ `todoRatio`）. */
export function donutOf(items: readonly { done: boolean }[]): { dash: string; text: string } {
  return ratioDonut(items.filter(x => x.done).length, items.length);
}
