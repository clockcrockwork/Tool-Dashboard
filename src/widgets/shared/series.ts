/**
 * グラフの値の読み方（P4a、docs/lgd/p4.md「P4a データ表示の入れ方」）. 手入力の文字・表の記録から、表示部品が受け取る値の形
 * （`Series`・`Parts`・`Grid`・`Ratio`、`feed.ts`）を作る純粋な関数。取り先の選び方は `chart-feed.ts`。
 *
 * - 手入力: `ラベル 値` を `,`・`、`・改行で区切る。ラベルを省くと番号（1, 2, …）。全角の数字・記号も読む。
 * - 表: 固定した行（見出し）のあとの行を上から読む。ラベルは A 列、値は選んだ列。値が空の行は飛ばし、数でないセルは飛ばして数える。
 * - どちらも値を作り足さない（読めない・無いときは見本で埋めない、data-feeds.md 1章）。
 */
import type { Grid, Parts, Point, Ratio, Series } from './feed';

/** 読める点の上限（棒・折れ線は詰めて描くので、多すぎると読めない）. ヒートマップは `HEAT_CELLS`. */
export const POINTS_MAX = 60;
export const HEAT_CELLS = 140;

/** 全角の英数字・記号を半角に（`３．５` → `3.5`、`－２` → `-2`）. */
function half(s: string): string {
  return s.replace(/[０-９Ａ-Ｚａ-ｚ．－＋，]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[−ー]/g, '-');
}

/** 1つの数（`1,284` の区切りも読む）. 数でなければ null. */
export function readNum(raw: string): number | null {
  const s = half(raw.trim()).replace(/,/g, '').replace(/%$/, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

export type ManualRead = Readonly<{ points: Point[]; bad: number[] }>;

/**
 * 1項目: ラベル・区切り（空白・`:`・`=`）・値. 値の符号は先頭か区切りのあとだけ（`コーヒー3` の `ー` は符号でない）。
 * 値は `3`・`3.5`・`.5`・`1,284`・`12%`（全角も）. レビュー 2026-12-15 #44.
 */
const ITEM = /^(.*?)([\s:：=＝]*)((?:(?<=^|[\s:：=＝])[-+－＋−ー])?(?:[\d０-９][\d０-９,，.．]*|[.．][\d０-９]+)%?)$/;
const GLUED = /[0-9０-９A-Za-zＡ-Ｚａ-ｚ.,，．+\-－＋−]$/;
/** 範囲・符号の記号で終わるラベル（`3 - 4`・`1〜 5`）: 区切りがあっても範囲か符号の書き間違いなので読まない（P4a レビューの nit、P4b で）. */
const RANGE_END = /[-－＋+−~～〜]$/;

/**
 * 手入力の値. 区切りは改行・`,`・`、`（数の中の桁区切りと紛れないよう、`,` のあとに空白か文字が続くときだけ区切る:
 * `1,284` は1つの数）. `bad` は読めなかった項目の番号（1から）.
 */
export function parseManual(text: string): ManualRead {
  const items = text.split(/\n|、|,(?!\d{3}(?:\D|$))/).map(x => x.trim()).filter(Boolean);
  const points: Point[] = [];
  const bad: number[] = [];
  items.forEach((it, i) => {
    const m = ITEM.exec(it);
    const label = (m?.[1] ?? '').trim();
    // ラベルと値が区切りなしで続き、ラベルが英数字・記号で終わる（`1e5`・`3-4`・`0x10`）なら読み違えるので読まない
    const glued = !!m && label !== '' && ((!m[2] && GLUED.test(label)) || RANGE_END.test(label));
    const v = m && !glued ? readNum(m[3] ?? '') : null;
    if (v === null) { bad.push(i + 1); return; }
    points.push({ label: label || String(points.length + 1), v });
  });
  return { points, bad };
}

/** 列の名前（`B`・`aa`）を番号に（A=0）. 読めなければ null. */
export function colIndex(name: string): number | null {
  const s = half(name.trim()).toUpperCase();
  if (!/^[A-Z]{1,2}$/.test(s)) return null;
  let n = 0;
  for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export type TableRead = Readonly<{ points: Point[]; skipped: number }>;

/** 表の行から点を読む. `fixR` 行（見出し）は読まない。`col` が無い表なら点は0. */
export function tablePoints(rows: readonly (readonly string[])[], fixR: number, col: number): TableRead {
  const points: Point[] = [];
  let skipped = 0;
  for (const row of rows.slice(fixR)) {
    const cell = (row[col] ?? '').trim();
    if (!cell) continue;
    const v = readNum(cell);
    if (v === null) { skipped++; continue; }
    const label = col === 0 ? String(points.length + 1) : (row[0] ?? '').trim();
    points.push({ label: label || String(points.length + 1), v });
  }
  return { points, skipped };
}

/** 棒・折れ線: 新しい方（後ろ）から `POINTS_MAX` 点. */
export const toSeries = (points: readonly Point[]): Series => ({ points: points.slice(-POINTS_MAX) });

/** 円: 負の値と0を除き、3つまで（多いときは大きい2つと「その他」）. */
export function toParts(points: readonly Point[]): Parts {
  const pos = points.filter(p => p.v > 0);
  if (pos.length <= 3) return { items: pos };
  const big = [...pos].sort((a, b) => b.v - a.v).slice(0, 2);
  const rest = pos.filter(p => !big.includes(p)).reduce((a, p) => a + p.v, 0);
  return { items: [...pos.filter(p => big.includes(p)), { label: 'その他', v: rest }] };
}

/** ヒートマップ: 新しい方から 140 マス、最大値を3とした4段（0以下は0）. */
export function toGrid(points: readonly Point[]): Grid {
  const vs = points.slice(-HEAT_CELLS).map(p => p.v);
  const max = Math.max(0, ...vs);
  return { levels: vs.map(v => (v <= 0 || max <= 0 ? 0 : Math.max(1, Math.ceil(v / max * 3)))) };
}

/** ドーナツの手入力: `3/8`（済み/全部）か `3 8`. 読めなければ null. */
export function parseRatio(text: string): Ratio | null {
  const m = /^\s*(\S+)\s*[/／\s]\s*(\S+)\s*$/.exec(half(text));
  const done = m ? readNum(m[1] ?? '') : null;
  const total = m ? readNum(m[2] ?? '') : null;
  if (done === null || total === null || total <= 0 || done < 0 || done > total) return null;
  return { done, total };
}
