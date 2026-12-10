/**
 * データ表示（P2f）の6種の見本と計算. プロトタイプ（Main.dc.html の script 4400〜4492 行・6018〜6025 行）の値と式をそのまま移す。
 * どれも設定（`f: []`）と記録を持たない見本の表示で、外へ取りに行かない（データの入れ方は仕様に無い。docs/lgd/deferred.md「P2f」）。
 * ドーナツだけは見本ではなく TODO の記録（最初の配置 `todo`）の「済み / 全部」を出す（プロトタイプ `todoRatio`）。
 */

/** 曜日（日曜始まり、プロトタイプ `dows`）. */
const DOWS = ['日', '月', '火', '水', '木', '金', '土'] as const;

/** 棒グラフ「集中時間」: 月〜日の時間（h）. */
export const BAR_SRC: readonly number[] = [3.5, 4, 2.5, 5, 4.5, 1.5, 3.5];

export type BarCol = Readonly<{ tip: string; h: string; l: string; on: boolean }>;

/** 月曜始まりの7本。今日の棒だけ `on`（プロトタイプ `todayIdx = (getDay() + 6) % 7`）. */
export function barCols(now: Date): BarCol[] {
  const max = Math.max(...BAR_SRC);
  const today = (now.getDay() + 6) % 7;
  return BAR_SRC.map((v, i) => {
    const l = DOWS[(i + 1) % 7] ?? '';
    return { tip: l + ' ' + String(v) + 'h', h: String(v / max * 100) + '%', l, on: i === today };
  });
}
export const barTotal = (): string => String(BAR_SRC.reduce((a, b) => a + b, 0));

/** 折れ線グラフ「訪問」: 12点. */
export const LINE_SRC: readonly number[] = [32, 40, 36, 48, 44, 58, 52, 61, 57, 70, 66, 78];

/** viewBox 0 0 100 40 の線（プロトタイプ `lineD`）. */
export function lineD(src: readonly number[] = LINE_SRC): string {
  return src.map((v, i) => (i ? 'L' : 'M') + (i / (src.length - 1) * 100).toFixed(1) + ' ' + (36 - (v - 32) / 46 * 30).toFixed(1)).join(' ');
}
export const lineArea = (src: readonly number[] = LINE_SRC): string => lineD(src) + ' L100 40 L0 40 Z';

/** ヒートマップ「直近20週の活動量」: 140マスの濃さ 0〜3（プロトタイプ `_heat`、決まった式で毎回同じ）. */
export function heatLevels(): number[] {
  const out: number[] = [];
  for (let i = 0; i < 140; i++) {
    const v = (i * 7919 + (i % 7) * 131) % 17;
    out.push(v < 6 ? 0 : v < 11 ? 1 : v < 15 ? 2 : 3);
  }
  return out;
}
export const HEAT_COLORS = ['var(--fill)', 'color-mix(in oklab, var(--c1) 32%, transparent)', 'color-mix(in oklab, var(--c1) 64%, transparent)', 'var(--c1)'] as const;

/** ドーナツ: 済みの割合と「済み/全部」（TODO が空なら 0）. 円周 2π×38 = 238.76. */
export function donutOf(items: readonly { done: boolean }[]): { dash: string; text: string } {
  const done = items.filter(x => x.done).length;
  const ratio = items.length ? done / items.length : 0;
  return { dash: String(ratio * 238.76) + ' 238.76', text: String(done) + '/' + String(items.length) };
}
