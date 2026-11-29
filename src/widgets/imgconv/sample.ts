/**
 * 画像変換の「見本で試す」（プロトタイプ `icSample`・`icFake`）. **プロトタイプ専用の機能**（実装ガイド 付録「確認用の機能（本実装に入れない）」）
 * なので、開発用のビルド（`import.meta.env.DEV`）だけで読み込む（`status.ts` の `imgSample`）。本番のビルドには入らない。
 *
 * 時間で模擬した4件（海辺.jpg・スクリーンショット・ロゴ・HEIC）を足し、段階を進めて大きさの見積もりで「完了」にする。見本の行は保存できない
 * （「見本なので保存できません」）。実際の変換はしない。
 */
import { fitSize, outName, type ImgItem, type ImgOpt } from './imgconv';

export type SampleSpec = Readonly<{ w0: number; h0: number; flat: boolean; bad: string }>;

export function sampleItems(at: string): { item: ImgItem; spec: SampleSpec }[] {
  const rows: [string, number, number, number, string, boolean, string][] = [
    ['海辺.jpg', 4.8, 4032, 3024, 'linear-gradient(160deg, var(--w1), var(--w4))', false, ''],
    ['スクリーンショット 2026-11-18.png', 2.1, 2880, 1800, 'linear-gradient(160deg, var(--w3), var(--w1))', true, ''],
    ['ロゴ.png', 0.18, 1024, 1024, 'linear-gradient(160deg, var(--w2), var(--w3))', true, ''],
    ['IMG_2041.heic', 3.2, 4032, 3024, 'var(--fill2)', false, 'このブラウザでは読み込めない形式です'],
  ];
  return rows.map((x, i) => ({
    item: { id: 'f' + at + String(i), n: x[0], sz: Math.round(x[1] * 1048576), st: 'wait', p: 0, out: 0, er: '', ek: '', key: '', bg: x[4], fake: true },
    spec: { w0: x[2], h0: x[3], flat: x[5], bad: x[6] },
  }));
}

/** Steps of a sample row (prototype `icFake`): each `up` after `wait(ms)`; stops when the row is gone. */
export async function fakeRun(spec: SampleSpec, it: ImgItem, o: ImgOpt, up: (p: Partial<ImgItem>) => boolean): Promise<void> {
  const wait = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
  if (!up({ st: 'read', p: 0.1, key: o.key, er: '' })) return;
  for (let p = 0.18; p < 0.42; p += 0.08) { await wait(130); if (!up({ p })) return; }
  if (spec.bad) { await wait(160); up({ st: 'err', p: 0, er: spec.bad }); return; }
  const { k } = fitSize(spec.w0, spec.h0, o.max);
  if (!up({ st: 'conv', p: 0.48, ow: Math.round(spec.w0 * k), oh: Math.round(spec.h0 * k) })) return;
  for (let p = 0.56; p < 1; p += 0.08) { await wait(120); if (!up({ p })) return; }
  const base = ({ WebP: 0.24, JPEG: 0.32, PNG: 0.9, AVIF: 0.17 } as const)[o.fmt];
  const ratio = o.fmt === 'PNG' ? base * (spec.flat ? 0.5 : 1.2) : base * (spec.flat ? 1.6 : 1) * (0.45 + o.q * 0.7) * Math.max(0.2, k * k);
  up({ st: 'done', p: 1, out: Math.max(900, Math.round(it.sz * ratio)), on: outName(it.n, o.ext) });
}
