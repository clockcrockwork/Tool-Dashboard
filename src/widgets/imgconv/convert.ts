/**
 * 画像の変換（ブラウザの側）. 端末の中だけで変換する（`createImageBitmap` → canvas → `toBlob`。どこにも送らない、仕様書 13章）。
 * テストと Storybook では `setImgConverter` で差し替える。
 *
 * - JPEG は透明な部分を白で埋める。長辺の上限は縮めるときだけ。
 * - `toBlob` は書き出せない形式を頼まれると PNG で返すので、返ってきた形式を確かめ、違えば `fmt`（「このブラウザはAVIFで書き出せません」）。
 * - 読めない形式（HEIC など）は `dec`、Blob が作れない（大きすぎる）ときは `big`。
 * - 縦横が上限（`dims.ts`、4000万画素・一辺 16384px）を超える画像は、読み込む前にファイルから縦横を読んで `huge` で断る
 *   （展開すると巨大な画像で画面が固まらないように。レビュー 2026-12-04 #28）。縦横を確かめられない画像は読み込まずに `unk` で
 *   断る（fail-closed、ファイルの大きさでは判断しない。2026-12-05 #28）。読み込んだあとにも念のため確かめる。
 * - canvas を通して書き出すので、EXIF（撮影の位置など）は出力に残らない。
 * - 仕様書の「本実装では Worker の OffscreenCanvas に移す」は P3（docs/lgd/deferred.md）。いまは画面の側で1件ずつ。
 */
import { fitSize, type ImgErr, type ImgOpt } from './imgconv';
import { imageDims, tooLarge } from './dims';

export type ConvStep = Readonly<{ w: number; h: number; ow: number; oh: number }>;
export type ConvResult = Readonly<{ ok: true; blob: Blob }> | Readonly<{ ok: false; ek: Exclude<ImgErr, '' | 'gone'> }>;

export type ImgConverter = Readonly<{
  /** Reads the image (null: unreadable), then `size` reports the sizes before the conversion step. */
  convert: (file: Blob, opt: ImgOpt, size: (s: ConvStep) => void) => Promise<ConvResult>;
}>;

export const BROWSER_CONVERTER: ImgConverter = {
  convert: async (file, opt, size) => {
    // Fail-closed: an image whose size cannot be told for sure is not decoded (review 2026-12-05 #28).
    const dim = await imageDims(file);
    if (!dim) return { ok: false, ek: 'unk' };
    if (tooLarge(dim)) return { ok: false, ek: 'huge' };
    let img: ImageBitmap;
    try { img = await createImageBitmap(file); } catch { return { ok: false, ek: 'dec' }; }
    try {
      if (tooLarge({ w: img.width, h: img.height })) return { ok: false, ek: 'huge' };
      const { ow, oh } = fitSize(img.width, img.height, opt.max);
      size({ w: img.width, h: img.height, ow, oh });
      await new Promise(r => setTimeout(r, 30));
      const cv = document.createElement('canvas');
      cv.width = ow;
      cv.height = oh;
      const cx = cv.getContext('2d');
      if (!cx) return { ok: false, ek: 'big' };
      if (opt.mime === 'image/jpeg') { cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, ow, oh); }
      cx.imageSmoothingQuality = 'high';
      cx.drawImage(img, 0, 0, ow, oh);
      const blob = await new Promise<Blob | null>(r => { cv.toBlob(r, opt.mime, opt.q); });
      if (!blob) return { ok: false, ek: 'big' };
      if (blob.type !== opt.mime) return { ok: false, ek: 'fmt' };
      return { ok: true, blob };
    } catch {
      return { ok: false, ek: 'big' };
    } finally {
      try { img.close(); } catch { /* closed */ }
    }
  },
};

let conv: ImgConverter = BROWSER_CONVERTER;
export const imgConverter = (): ImgConverter => conv;
export function setImgConverter(c: ImgConverter): void { conv = c; }
export function resetImgConverter(): void { conv = BROWSER_CONVERTER; }
