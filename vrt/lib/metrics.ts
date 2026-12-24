// 画像の比較: SSIM（ssim.js）と差分画素率（pixelmatch）。
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { ssim } from 'ssim.js';
import type { Rect } from './types.ts';

/** 合格ライン（ユーザー合意済み）: 1画面ごとに SSIM ≥ 0.95 かつ 差分画素率 ≤ 5% */
export const PASS = { ssim: 0.95, diffRatio: 0.05 } as const;
/** pixelmatch の設定: しきい値 0.1、アンチエイリアスの画素は差分に数えない */
export const PIXELMATCH = { threshold: 0.1, includeAA: false } as const;
/**
 * ssim.js の設定（既定値に頼らず全部書く）: 11px 窓、weber 実装、短辺 256px 相当への縮小（Wang らの原典と同じ方式）、
 * 整数でのグレー変換。ssim.js 5 で既定値が変わった（gaussian・wang・matlab）ため、合格ラインを決めた 3.x と同じ計算に固定する。
 */
export const SSIM_OPTIONS = {
  ssim: 'weber',
  downsample: 'original',
  windowSize: 11,
  maxSize: 256,
  rgb2grayVersion: 'integer',
  k1: 0.01,
  k2: 0.03,
  bitDepth: 8,
} as const;

export interface CompareResult {
  width: number;
  height: number;
  /** 2枚の大きさが違った（大きい方に合わせ、はみ出しは差分扱い） */
  sizeMismatch: boolean;
  ssim: number;
  diffPixels: number;
  diffRatio: number;
  pass: boolean;
  diffPng: Buffer;
}

export function readPng(buf: Buffer): PNG {
  return PNG.sync.read(buf);
}

/** 大きさをそろえる（足りない部分は透明=差分になる） */
function padTo(img: PNG, w: number, h: number): PNG {
  if (img.width === w && img.height === h) return img;
  const out = new PNG({ width: w, height: h });
  out.data.fill(0);
  PNG.bitblt(img, out, 0, 0, Math.min(img.width, w), Math.min(img.height, h), 0, 0);
  return out;
}

/** `Scenario.cover`: 矩形を mask と同じ色（#FF00FF）で塗る */
function paint(img: PNG, rects: readonly Rect[]): void {
  for (const [x, y, w, h] of rects) {
    for (let j = Math.max(0, y); j < Math.min(img.height, y + h); j++) {
      for (let i = Math.max(0, x); i < Math.min(img.width, x + w); i++) img.data.set([255, 0, 255, 255], (j * img.width + i) * 4);
    }
  }
}

export function compareImages(expectedBuf: Buffer, actualBuf: Buffer, cover: readonly Rect[] = []): CompareResult {
  const a0 = readPng(expectedBuf);
  const b0 = readPng(actualBuf);
  const width = Math.max(a0.width, b0.width);
  const height = Math.max(a0.height, b0.height);
  const sizeMismatch = a0.width !== b0.width || a0.height !== b0.height;
  const a = padTo(a0, width, height);
  const b = padTo(b0, width, height);
  paint(a, cover);
  paint(b, cover);
  const diff = new PNG({ width, height });
  const diffPixels = pixelmatch(a.data, b.data, diff.data, width, height, { ...PIXELMATCH });
  const diffRatio = diffPixels / (width * height);
  const { mssim } = ssim(
    { data: new Uint8ClampedArray(a.data), width, height },
    { data: new Uint8ClampedArray(b.data), width, height },
    { ...SSIM_OPTIONS },
  );
  const pass = !sizeMismatch && mssim >= PASS.ssim && diffRatio <= PASS.diffRatio;
  return { width, height, sizeMismatch, ssim: mssim, diffPixels, diffRatio, pass, diffPng: PNG.sync.write(diff) };
}
