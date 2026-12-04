/**
 * メーターの行の形と文言（表示部品 `MeterView.vue` が使う）. 取り先は `feed.ts` のフィード（docs/lgd/data-feeds.md 3章）。
 */
import type { Gauge, Reading } from './feed';

export type MeterRow = Readonly<{
  /** 行の名前（`data-meter`）. */
  key: string;
  /** 読み上げ・ツールチップの名前. */
  label: string;
  /** 24×24 の線のアイコン（`path` の `d`）. */
  icon: string;
  /** 帯の色（省略で既定の色）. */
  color?: string;
  reading: Reading<Gauge>;
}>;

/** 数の欄（幅 20px）と、ツールチップの文. 値の無いときは記号だけ（見本の数を出さない）. */
export function meterText(r: Reading<Gauge>): { num: string; title: string } {
  const note = r.note ? '（' + r.note + '）' : '';
  switch (r.state) {
    case 'ok': return { num: String(Math.round(r.value?.pct ?? 0)), title: String(Math.round(r.value?.pct ?? 0)) + '%' + note };
    case 'load': return { num: '…', title: '読み込み中' };
    case 'none': return { num: '—', title: 'この環境では読めません' + note };
    case 'err': return { num: '—', title: '読み取れませんでした' + note };
  }
}
