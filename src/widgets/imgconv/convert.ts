/**
 * 画像の変換（ブラウザの側）. 端末の中だけで変換する（`createImageBitmap` → canvas → `toBlob`。どこにも送らない、仕様書 13章）。
 * テストと Storybook では `setImgConverter` で差し替える。
 *
 * - JPEG は透明な部分を白で埋める。長辺の上限は縮めるときだけ。
 * - `toBlob` は書き出せない形式を頼まれると PNG で返すので、返ってきた形式を確かめ、違えば `fmt`（「このブラウザはAVIFで書き出せません」）。
 * - 読めない形式（HEIC など）は `dec`、Blob が作れない（大きすぎる）ときは `big`。
 * - 仕様書の「本実装では Worker の OffscreenCanvas に移す」は P3（docs/lgd/deferred.md）。いまは画面の側で1件ずつ。
 */
import { fitSize, type ImgErr, type ImgOpt } from './imgconv';

export type ConvStep = Readonly<{ w: number; h: number; ow: number; oh: number }>;
export type ConvResult = Readonly<{ ok: true; blob: Blob }> | Readonly<{ ok: false; ek: Exclude<ImgErr, '' | 'gone'> }>;

export type ImgConverter = Readonly<{
  /** Reads the image (null: unreadable), then `size` reports the sizes before the conversion step. */
  convert: (file: Blob, opt: ImgOpt, size: (s: ConvStep) => void) => Promise<ConvResult>;
}>;

export const BROWSER_CONVERTER: ImgConverter = {
  convert: async (file, opt, size) => {
    let img: ImageBitmap;
    try { img = await createImageBitmap(file); } catch { return { ok: false, ek: 'dec' }; }
    try {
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
