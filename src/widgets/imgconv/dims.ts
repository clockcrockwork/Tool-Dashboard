/**
 * 画像の縦横を、読み込む（デコードする）前にファイルの先頭から読む（レビュー 2026-12-04 #28）. 圧縮すると小さいが展開すると巨大な
 * 画像（20000×20000 の PNG など）は、`createImageBitmap` の間に画面が固まり、端末によってはタブが落ちるので、その前に断る。
 * PNG・GIF・WebP・JPEG・BMP を読む。読めない形式（AVIF・HEIC など）は null（デコードのあとで確かめる）.
 */

/** 画素数の上限（4000万画素。4K の写真は約 830 万画素）と、一辺の上限（多くのブラウザの canvas の限界）. */
export const IMG_PIXELS_MAX = 40_000_000;
export const IMG_SIDE_MAX = 16_384;

export type Dims = Readonly<{ w: number; h: number }>;

export const tooLarge = (d: Dims): boolean => d.w * d.h > IMG_PIXELS_MAX || d.w > IMG_SIDE_MAX || d.h > IMG_SIDE_MAX;

/** Bytes read from the start of the file (JPEG keeps its size after the EXIF block, which is at most 64KB). */
const HEAD = 256 * 1024;

export function dimsOf(b: Uint8Array): Dims | null {
  const u16be = (i: number): number => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
  const u16le = (i: number): number => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
  const u24le = (i: number): number => u16le(i) | ((b[i + 2] ?? 0) << 16);
  const u32be = (i: number): number => ((u16be(i) << 16) >>> 0) + u16be(i + 2);
  const i32le = (i: number): number => u16le(i) | (u16le(i + 2) << 16);
  const ascii = (i: number, n: number): string => String.fromCharCode(...b.subarray(i, i + n));
  // PNG: signature, then IHDR width/height (big endian).
  if (b.length >= 24 && b[0] === 0x89 && ascii(1, 3) === 'PNG') return { w: u32be(16), h: u32be(20) };
  // GIF: logical screen size (little endian).
  if (b.length >= 10 && ascii(0, 3) === 'GIF') return { w: u16le(6), h: u16le(8) };
  // BMP: BITMAPINFOHEADER width/height (height may be negative: top-down).
  if (b.length >= 26 && ascii(0, 2) === 'BM') return { w: Math.abs(i32le(18)), h: Math.abs(i32le(22)) };
  // WebP: RIFF....WEBP and the first chunk.
  if (b.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const c = ascii(12, 4);
    if (c === 'VP8X') return { w: u24le(24) + 1, h: u24le(27) + 1 };
    if (c === 'VP8L') {
      const v = (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | ((b[24] ?? 0) << 24);
      return { w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 };
    }
    if (c === 'VP8 ') return { w: u16le(26) & 0x3fff, h: u16le(28) & 0x3fff };
    return null;
  }
  // JPEG: walk the segments to a start-of-frame marker (SOF0–SOF15 except DHT, JPG, DAC).
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1] ?? 0;
      if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: u16be(i + 7), h: u16be(i + 5) };
      i += 2 + u16be(i + 2);
    }
  }
  return null;
}

/** The size from the file's header, or null (unknown format, or it could not be read). */
export async function imageDims(f: Blob): Promise<Dims | null> {
  try {
    return dimsOf(new Uint8Array(await f.slice(0, HEAD).arrayBuffer()));
  } catch {
    return null;
  }
}
