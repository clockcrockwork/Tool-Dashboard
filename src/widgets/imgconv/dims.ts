/**
 * 画像の縦横を、読み込む（デコードする）前にファイルから読む（レビュー 2026-12-04 #28、2026-12-05 #28）. 圧縮すると小さいが
 * 展開すると巨大な画像（20000×20000 の PNG など）は、`createImageBitmap` の間に画面が固まり、端末によってはタブが落ちるので、
 * その前に断る。
 *
 * 確かめられないものは通さない（fail-closed。利用者の決定 2026-12-05）。ファイルの大きさで「小さいから安全」とはしない
 * （ファイルの大きさと展開したあとの大きさは別のこと）。縦横を確かに読めた画像だけを `Dims` で返し、ほかは null（呼ぶ側で断る）。
 * - PNG: 署名と IHDR。
 * - GIF: 画面の大きさと、すべての画像ブロックの位置＋大きさ（画面より大きいコマもある）。いちばん大きいもの。
 * - BMP: 情報ヘッダー（12 バイトの古い形と 40 バイト以上の形）。
 * - WebP: VP8X のキャンバス、VP8L・VP8 の大きさ（それぞれの印を確かめる）。
 * - JPEG: セグメントを長さで飛ばしながら、SOF までファイルの中を読み進める（先頭の一部だけを見ない。ICC などの大きなセグメントが
 *   前にあっても読める）。SOS や EOI が先に来た・長さが壊れている・高さが 0（DNL で後から決まる）ものは読めないとする。
 * - AVIF・HEIC（ISOBMFF）: `ispe`（画像の大きさ）と、連続画像の `tkhd`・サンプルの大きさ。見つかったうちいちばん大きいもの
 *   （格子に分けた画像は、全体の `ispe` がいちばん大きい）。どれも無ければ読めないとする。
 * - そのほか（SVG・TIFF・JPEG XL・ICO など）・壊れたもの・縦横が 0 のものは null。
 * 読む量と回数には上限を置く（壊れたファイルで回り続けない）。
 */

/** 画素数の上限（4000万画素。4K の写真は約 830 万画素）と、一辺の上限（多くのブラウザの canvas の限界）. */
export const IMG_PIXELS_MAX = 40_000_000;
export const IMG_SIDE_MAX = 16_384;

export type Dims = Readonly<{ w: number; h: number }>;

export const tooLarge = (d: Dims): boolean => d.w * d.h > IMG_PIXELS_MAX || d.w > IMG_SIDE_MAX || d.h > IMG_SIDE_MAX;

/** Reads parts of the file (cached by chunk, so walking small headers does not read the file again and again). */
type Src = Readonly<{ size: number; read: (pos: number, n: number) => Promise<Uint8Array> }>;
const CHUNK = 64 * 1024;
function blobSrc(f: Blob): Src {
  let at = -1;
  let buf = new Uint8Array(0);
  return {
    size: f.size,
    read: async (pos, n) => {
      if (pos < 0 || n <= 0) return new Uint8Array(0);
      if (at >= 0 && pos >= at && pos + n <= at + buf.length) return buf.subarray(pos - at, pos - at + n);
      if (n > CHUNK) return new Uint8Array(await f.slice(pos, pos + n).arrayBuffer());
      buf = new Uint8Array(await f.slice(pos, pos + CHUNK).arrayBuffer());
      at = pos;
      return buf.subarray(0, Math.min(n, buf.length));
    },
  };
}

const u16be = (b: Uint8Array, i: number): number => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u16le = (b: Uint8Array, i: number): number => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
const u24le = (b: Uint8Array, i: number): number => u16le(b, i) | ((b[i + 2] ?? 0) << 16);
const u32be = (b: Uint8Array, i: number): number => ((u16be(b, i) << 16) >>> 0) + u16be(b, i + 2);
const u32le = (b: Uint8Array, i: number): number => (u16le(b, i) + (u16le(b, i + 2) << 16)) >>> 0;
const i32le = (b: Uint8Array, i: number): number => u16le(b, i) | (u16le(b, i + 2) << 16);
const ascii = (b: Uint8Array, i: number, n: number): string => String.fromCharCode(...b.subarray(i, i + n));
const ok = (w: number, h: number): Dims | null => (w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h) ? { w, h } : null);
const max = (a: Dims | null, b: Dims | null): Dims | null => (!a ? b : !b ? a : { w: Math.max(a.w, b.w), h: Math.max(a.h, b.h) });

/** Steps at most this many segments / blocks / boxes (a broken file does not keep it going). */
const STEPS_MAX = 200_000;

function pngDims(h: Uint8Array): Dims | null {
  if (h.length < 24 || u32be(h, 8) !== 13 || ascii(h, 12, 4) !== 'IHDR') return null;
  return ok(u32be(h, 16), u32be(h, 20));
}

function bmpDims(h: Uint8Array): Dims | null {
  const hs = u32le(h, 14);
  if (hs === 12) return ok(u16le(h, 18), u16le(h, 20));
  if (hs >= 40 && h.length >= 26) return ok(Math.abs(i32le(h, 18)), Math.abs(i32le(h, 22)));
  return null;
}

function webpDims(h: Uint8Array): Dims | null {
  if (h.length < 30) return null;
  const c = ascii(h, 12, 4);
  if (c === 'VP8X') return ok(u24le(h, 24) + 1, u24le(h, 27) + 1);
  if (c === 'VP8L') {
    if (h[20] !== 0x2f) return null;
    const v = u32le(h, 21);
    return ok((v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1);
  }
  if (c === 'VP8 ') {
    if (h[23] !== 0x9d || h[24] !== 0x01 || h[25] !== 0x2a) return null;
    return ok(u16le(h, 26) & 0x3fff, u16le(h, 28) & 0x3fff);
  }
  return null;
}

async function gifDims(s: Src, h: Uint8Array): Promise<Dims | null> {
  if (h.length < 13) return null;
  let d: Dims | null = { w: u16le(h, 6), h: u16le(h, 8) };
  const flags = h[10] ?? 0;
  let pos = 13 + (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  const skipBlocks = async (): Promise<boolean> => {
    for (let n = 0; n < STEPS_MAX; n++) {
      const b = await s.read(pos, 1);
      if (!b.length) return false;
      pos += 1;
      if (b[0] === 0) return true;
      pos += b[0] ?? 0;
    }
    return false;
  };
  let frames = 0;
  for (let n = 0; n < STEPS_MAX; n++) {
    const b = await s.read(pos, 1);
    const t = b[0];
    if (t === undefined || t === 0x3b) break;
    if (t === 0x21) {
      pos += 2;
      if (!await skipBlocks()) return null;
    } else if (t === 0x2c) {
      const id = await s.read(pos + 1, 9);
      if (id.length < 9) return null;
      const left = u16le(id, 0), top = u16le(id, 2), fw = u16le(id, 4), fh = u16le(id, 6), f = id[8] ?? 0;
      d = max(d, { w: left + fw, h: top + fh });
      frames++;
      pos += 10 + (f & 0x80 ? 3 * 2 ** ((f & 7) + 1) : 0) + 1;
      if (!await skipBlocks()) return null;
    } else {
      // Bytes after the images (decoders stop there); before any image, it is not a GIF that can be read.
      if (!frames) return null;
      break;
    }
  }
  return frames && d ? ok(d.w, d.h) : null;
}

async function jpegDims(s: Src): Promise<Dims | null> {
  let pos = 2;
  for (let n = 0; n < STEPS_MAX && pos < s.size; n++) {
    const b = await s.read(pos, 2);
    if (b.length < 2 || b[0] !== 0xff) return null;
    const m = b[1] ?? 0;
    if (m === 0xff) { pos += 1; continue; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { pos += 2; continue; }
    if (m === 0xd8 || m === 0xd9 || m === 0xda) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      const f = await s.read(pos + 2, 7);
      if (f.length < 7) return null;
      return ok(u16be(f, 5), u16be(f, 3));
    }
    const l = await s.read(pos + 2, 2);
    const len = u16be(l, 0);
    if (l.length < 2 || len < 2) return null;
    pos += 2 + len;
  }
  return null;
}

const HEIF_BRANDS = new Set(['avif', 'avis', 'heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);
/** Boxes whose children are walked, and how many bytes come before the children (FullBox version/flags, entry count). */
const CONTAINERS: Readonly<Record<string, number>> = { meta: 4, iprp: 0, ipco: 0, moov: 0, trak: 0, mdia: 0, minf: 0, stbl: 0, stsd: 8 };
const SAMPLE_ENTRIES = new Set(['av01', 'hvc1', 'hev1']);

async function heifDims(s: Src): Promise<Dims | null> {
  const fl = u32be(await s.read(0, 4), 0);
  if (fl < 16 || fl > 4096) return null;
  const h = await s.read(0, fl);
  if (h.length < fl) return null;
  const brands = [ascii(h, 8, 4)];
  for (let i = 16; i + 4 <= fl; i += 4) brands.push(ascii(h, i, 4));
  if (!brands.some(b => HEIF_BRANDS.has(b))) return null;
  let d: Dims | null = null;
  let steps = 0;
  const walk = async (start: number, end: number, depth: number): Promise<boolean> => {
    let pos = start;
    while (pos + 8 <= end) {
      if (++steps > STEPS_MAX || depth > 8) return false;
      const hd = await s.read(pos, 16);
      if (hd.length < 8) return false;
      let size = u32be(hd, 0);
      const type = ascii(hd, 4, 4);
      let head = 8;
      if (size === 1) {
        if (hd.length < 16 || u32be(hd, 8) !== 0) return false;
        size = u32be(hd, 12);
        head = 16;
      } else if (size === 0) size = end - pos;
      if (size < head || pos + size > end) return false;
      const box = pos + head;
      if (type === 'ispe') {
        const b = await s.read(box, 12);
        if (b.length < 12) return false;
        d = max(d, ok(u32be(b, 4), u32be(b, 8)));
      } else if (type === 'tkhd') {
        const v = (await s.read(box, 1))[0];
        const b = await s.read(box + (v === 1 ? 88 : 76), 8);
        if (b.length === 8) d = max(d, ok(u32be(b, 0) >>> 16, u32be(b, 4) >>> 16));
      } else if (SAMPLE_ENTRIES.has(type)) {
        const b = await s.read(box + 24, 4);
        if (b.length === 4) d = max(d, ok(u16be(b, 0), u16be(b, 2)));
      } else if (type in CONTAINERS) {
        if (!await walk(box + (CONTAINERS[type] ?? 0), pos + size, depth + 1)) return false;
      }
      pos += size;
    }
    return true;
  };
  if (!await walk(0, s.size, 0)) return null;
  return d;
}

/**
 * The size of the image, read from the file without decoding it; null when it cannot be told for sure (an unknown format, a
 * broken header, or no size found). The caller refuses null (fail-closed).
 */
export async function imageDims(f: Blob): Promise<Dims | null> {
  try {
    const s = blobSrc(f);
    const h = await s.read(0, 64);
    if (h.length >= 8 && h[0] === 0x89 && ascii(h, 1, 7) === 'PNG\r\n\u001a\n') return pngDims(h);
    if (h.length >= 6 && (ascii(h, 0, 6) === 'GIF87a' || ascii(h, 0, 6) === 'GIF89a')) return await gifDims(s, h);
    if (h.length >= 2 && ascii(h, 0, 2) === 'BM') return bmpDims(h);
    if (h.length >= 12 && ascii(h, 0, 4) === 'RIFF' && ascii(h, 8, 4) === 'WEBP') return webpDims(h);
    if (h[0] === 0xff && h[1] === 0xd8) return await jpegDims(s);
    if (h.length >= 12 && ascii(h, 4, 4) === 'ftyp') return await heifDims(s);
    return null;
  } catch {
    return null;
  }
}
