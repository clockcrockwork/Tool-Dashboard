import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { createRecords, memoryBackend } from '../../app/store/records';
import { REGISTRY } from '../../app/registry/registry';
import { runtimeOf } from '../../app/runtime/runtime';
import { toastTexts } from '../../app/runtime/test-fixtures';
import { WIDGET_DATA } from '../index';
import { ERR_TEXT, IMG_LIST_MAX, errKind, fitSize, fixOf, fmtB, imgOpt, isImageFile, outName, pctF, rowView, summary, type ImgItem } from './imgconv';
import { BROWSER_CONVERTER, resetImgConverter, setImgConverter, type ConvResult } from './convert';
import { IMG_PIXELS_MAX, imageDims, tooLarge } from './dims';
import { addFiles, canRerun, clearItems, imgSample, itemsOf, removeItem, rerunChanged, retryWith, saveAll } from './status';

const NOW = new Date(2026, 10, 19, 10, 24, 36).getTime();
function dash() {
  const backend = memoryBackend();
  const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, now: () => NOW, records: createRecords(backend), setTimeout: () => 0 });
  return { d, backend };
}
/** A small PNG header (64×48) padded to `size` bytes: the size check reads it (an image without a readable size is refused). */
const pngHead = (w = 64, h = 48): number[] => [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, w >>> 8, w & 255, 0, 0, h >>> 8, h & 255, 8, 6, 0, 0, 0];
const file = (name: string, type: string, size = 1000): File => {
  const b = new Uint8Array(Math.max(size, 32));
  b.set(pngHead());
  return new File([b], name, { type });
};
const item = (o: Partial<ImgItem>): ImgItem => ({ id: 'i', n: 'a.png', sz: 1000, st: 'done', p: 1, out: 400, er: '', ek: '', key: 'WebP/80/元のまま', bg: '', ...o });

/** A converter that answers from the file name: `*.heic` unreadable, `big*` too large, AVIF not writable. */
function fakeConverter(): { calls: string[] } {
  const f = { calls: [] as string[] };
  setImgConverter({
    convert: (blob, opt, size) => {
      const n = (blob as File).name;
      f.calls.push(n + ':' + opt.key);
      if (n.endsWith('.heic')) return Promise.resolve<ConvResult>({ ok: false, ek: 'dec' });
      size({ w: 4000, h: 3000, ...fitSize(4000, 3000, opt.max) });
      if (n.startsWith('big') && !opt.max) return Promise.resolve<ConvResult>({ ok: false, ek: 'big' });
      if (opt.fmt === 'AVIF') return Promise.resolve<ConvResult>({ ok: false, ek: 'fmt' });
      return Promise.resolve<ConvResult>({ ok: true, blob: new Blob([new Uint8Array(300)], { type: opt.mime }) });
    },
  });
  return f;
}

beforeEach(() => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
afterEach(() => { resetImgConverter(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('画像変換: 計算', () => {
  it('registry: request run, one placement, settings 形式・品質・長辺', () => {
    expect(REGISTRY.imgconv).toMatchObject({ run: 'request', multi: false, priv: false, net: '' });
    expect(REGISTRY.imgconv?.f.map(x => x.k)).toEqual(['fmt', 'q', 'max']);
  });
  it('options, sizes and names', () => {
    expect(imgOpt('JPEG', 72, '1280')).toEqual({ fmt: 'JPEG', q: 0.72, max: 1280, key: 'JPEG/72/1280', mime: 'image/jpeg', ext: 'jpg' });
    expect(imgOpt('GIF', 5, {})).toMatchObject({ fmt: 'WebP', q: 0.4, max: 0, key: 'WebP/40/元のまま' });
    expect(fitSize(4032, 3024, 2048)).toMatchObject({ ow: 2048, oh: 1536 });
    expect(fitSize(800, 600, 2048)).toMatchObject({ ow: 800, oh: 600, k: 1 });
    expect(outName('海辺.jpg', 'webp')).toBe('海辺.webp');
    expect([fmtB(900), fmtB(184 * 1024), fmtB(4.8 * 1048576)]).toEqual(['900 B', '184 KB', '4.8 MB']);
    expect([pctF(1000, 390), pctF(1000, 1120), pctF(1000, 1000)]).toEqual(['−61%', '+12%', '±0%']);
    expect(isImageFile({ type: '', name: 'IMG.HEIC' })).toBe(true);
    expect(isImageFile({ type: 'text/plain', name: 'a.txt' })).toBe(false);
  });
  it('next steps on failed rows (選び直す・長辺を下げる・JPEG でもう一度)', () => {
    expect(fixOf(item({ st: 'err', ek: 'dec' }), 'WebP', '元のまま')).toEqual({ l: '選び直す', kind: 'repick' });
    expect(fixOf(item({ st: 'err', ek: 'big' }), 'WebP', '元のまま')).toEqual({ l: '長辺2048pxでもう一度', kind: 'retry', k: 'max', v: '2048' });
    expect(fixOf(item({ st: 'err', ek: 'big' }), 'WebP', '800')).toBeNull();
    expect(fixOf(item({ st: 'err', ek: 'fmt' }), 'AVIF', '元のまま')).toEqual({ l: 'JPEGでもう一度', kind: 'retry', k: 'fmt', v: 'JPEG' });
    expect(fixOf(item({ st: 'err', ek: 'fmt' }), 'JPEG', '元のまま')?.l).toBe('PNGでもう一度');
    expect(errKind(item({ st: 'err', er: 'このブラウザでは読み込めない形式です' }))).toBe('dec');
  });
  it('rows and the summary', () => {
    expect(rowView(item({ ow: 1024, oh: 1024, on: 'a.webp' }), true, 'WebP', '元のまま')).toMatchObject({ n: 'a.webp', meta: '1000 B → 400 B（−60%）・1024×1024', canDl: true, bar: false });
    expect(rowView(item({ st: 'err', ek: 'dec', er: 'x' }), false, 'WebP', '元のまま').meta).toBe('読めない形式です。JPEGかPNGで選び直してください');
    expect(rowView(item({ st: 'conv', p: 0.5, ow: 2, oh: 1 }), false, 'WebP', '元のまま')).toMatchObject({ meta: '1000 B・変換中・2×1', bar: true, pv: '50' });
    expect(summary([item({}), item({ id: 'j', st: 'err' }), item({ id: 'k', st: 'wait', p: 0 })])).toMatchObject({ main: '1000 B → 400 B', pct: '−60%', count: '2 / 3件・失敗1', busy: true, done: 1 });
    expect(summary([])).toMatchObject({ main: '', count: '0件', busy: false });
  });
});

describe('画像変換: 変換（要求実行、一覧と画像は保存しない）', () => {
  it('converts one by one; unreadable and unwritable rows fail with their reason, the others go on', async () => {
    const f = fakeConverter();
    const { d } = dash();
    await addFiles(d, 'imgconv', [file('a.png', 'image/png'), file('b.heic', ''), file('note.txt', 'text/plain')]);
    expect(toastTexts(d)).toContain('画像ではないファイルを除きました（1件）');
    expect(f.calls).toEqual(['a.png:WebP/80/元のまま', 'b.heic:WebP/80/元のまま']);
    expect(itemsOf(d, 'imgconv').map(x => [x.st, x.on ?? x.er])).toEqual([['done', 'a.webp'], ['err', 'このブラウザでは読み込めない形式です']]);
    d.setCfg('imgconv', 'fmt', 'AVIF');
    expect(canRerun(d, 'imgconv')).toBe(true);
    await rerunChanged(d, 'imgconv');
    expect(itemsOf(d, 'imgconv').map(x => x.er)).toEqual(['このブラウザはAVIFで書き出せません', 'このブラウザでは読み込めない形式です']);
    const first = itemsOf(d, 'imgconv')[0];
    await retryWith(d, 'imgconv', first?.id ?? '', 'fmt', 'JPEG');
    expect(d.cfgOf('imgconv', 'fmt')).toBe('JPEG');
    expect(itemsOf(d, 'imgconv')[0]).toMatchObject({ st: 'done', on: 'a.jpg' });
  });
  it('too large → 「長辺2048pxでもう一度」 changes the setting and redoes that row', async () => {
    fakeConverter();
    const { d } = dash();
    await addFiles(d, 'imgconv', [file('big.png', 'image/png')]);
    expect(itemsOf(d, 'imgconv')[0]?.ek).toBe('big');
    await retryWith(d, 'imgconv', itemsOf(d, 'imgconv')[0]?.id ?? '', 'max', '2048');
    expect(itemsOf(d, 'imgconv')[0]).toMatchObject({ st: 'done', ow: 2048, oh: 1536 });
  });
  it('a row removed while it converts drops its result (stale run)', async () => {
    let release: (r: ConvResult) => void = () => {};
    setImgConverter({ convert: () => new Promise<ConvResult>((ok) => { release = ok; }) });
    const { d } = dash();
    const p = addFiles(d, 'imgconv', [file('a.png', 'image/png')]);
    const id = itemsOf(d, 'imgconv')[0]?.id ?? '';
    removeItem(d, 'imgconv', id);
    release({ ok: true, blob: new Blob(['x'], { type: 'image/webp' }) });
    await p;
    expect(itemsOf(d, 'imgconv')).toEqual([]);
  });
  it('the list and images are not saved: runtime only, nothing in the section, the record store or the export', async () => {
    fakeConverter();
    const { d, backend } = dash();
    await addFiles(d, 'imgconv', [file('secret.png', 'image/png')]);
    expect(itemsOf(d, 'imgconv')).toHaveLength(1);
    expect(runtimeOf(d).state<{ phase: string } | null>('imgconv', null)?.phase).toBe('idle');
    expect(d.exportJson()).not.toContain('secret');
    expect(backend.map.size).toBe(0);
    expect(JSON.stringify(d.data)).not.toContain('secret');
    clearItems(d, 'imgconv');
    expect(itemsOf(d, 'imgconv')).toEqual([]);
    expect(toastTexts(d)).toContain('一覧を空にしました');
  });
  it('at most 30 at once', async () => {
    fakeConverter();
    const { d } = dash();
    await addFiles(d, 'imgconv', Array.from({ length: 32 }, (_, i) => file('p' + String(i) + '.png', 'image/png')));
    expect(itemsOf(d, 'imgconv')).toHaveLength(30);
    expect(toastTexts(d)).toContain('一度に追加できるのは30件までです');
  });
  it('at most 100 in the list, even over several adds (レビュー 2026-12-04 #28)', async () => {
    fakeConverter();
    const { d } = dash();
    const batch = (k: number, n: number): File[] => Array.from({ length: n }, (_, i) => file('p' + String(k) + '-' + String(i) + '.png', 'image/png'));
    for (let k = 0; k < 3; k++) await addFiles(d, 'imgconv', batch(k, 30));
    expect(itemsOf(d, 'imgconv')).toHaveLength(90);
    await addFiles(d, 'imgconv', batch(3, 20));
    expect(itemsOf(d, 'imgconv')).toHaveLength(IMG_LIST_MAX);
    expect(toastTexts(d)).toContain('一覧に置けるのは100件までです（10件を追加）');
    await addFiles(d, 'imgconv', batch(4, 1));
    expect(itemsOf(d, 'imgconv')).toHaveLength(IMG_LIST_MAX);
    expect(toastTexts(d)).toContain('一覧に置けるのは100件までです。保存したものを消してから追加してください');
  });
  it('「すべて保存」 says the downloads were started, not that they were saved; samples cannot be saved', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { createElement: () => ({ click: vi.fn() }) });
    fakeConverter();
    const { d } = dash();
    void addFiles(d, 'imgconv', [file('a.png', 'image/png')]);
    await vi.runAllTimersAsync();
    saveAll(d, 'imgconv');
    await vi.runAllTimersAsync();
    expect(toastTexts(d)).toContain('1件の保存を始めました');
    expect(toastTexts(d).join()).not.toContain('件を保存しました');
  });
  it('見本で試す (development builds only) adds 4 simulated rows that end as the prototype ones (仕様書 13章「7.1 MB → 2.0 MB −71%　4件・失敗1」)', async () => {
    await import('./sample');
    vi.useFakeTimers();
    const { d } = dash();
    const run = imgSample(d, 'imgconv');
    for (let i = 0; i < 60 && (itemsOf(d, 'imgconv').length < 4 || summary(itemsOf(d, 'imgconv')).busy); i++) await vi.advanceTimersByTimeAsync(200);
    await run;
    expect(summary(itemsOf(d, 'imgconv'))).toMatchObject({ main: '7.1 MB → 2.0 MB', pct: '−71%', count: '4件・失敗1' });
    saveAll(d, 'imgconv');
    expect(toastTexts(d)).toContain('見本なので保存できません');
  });
});

describe('画像変換: 読む前の縦横（レビュー 2026-12-04 #28、2026-12-05 #28 fail-closed）', () => {
  const be16 = (n: number): number[] => [(n >>> 8) & 255, n & 255];
  const be32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const le16 = (n: number): number[] => [n & 255, (n >>> 8) & 255];
  const le24 = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
  const le32 = (n: number): number[] => [...le16(n & 0xffff), ...le16((n >>> 16) & 0xffff)];
  const asc = (t: string): number[] => [...t].map(c => c.charCodeAt(0));
  const blob = (...parts: (number[] | Uint8Array)[]): Blob => new Blob(parts.map(p => Uint8Array.from(p)));
  const dims = (...parts: (number[] | Uint8Array)[]) => imageDims(blob(...parts));
  const png = (w: number, h: number): number[] => [0x89, ...asc('PNG'), 13, 10, 26, 10, 0, 0, 0, 13, ...asc('IHDR'), ...be32(w), ...be32(h), 8, 6, 0, 0, 0];
  /** GIF: screen w×h, then one image block (`fw`×`fh` at `left`,`top`) and the trailer. */
  const gif = (w: number, h: number, f: [number, number, number, number] = [0, 0, w, h]): number[] => [
    ...asc('GIF89a'), ...le16(w), ...le16(h), 0, 0, 0,
    0x21, 0xf9, 4, 0, 0, 0, 0, 0,
    0x2c, ...le16(f[0]), ...le16(f[1]), ...le16(f[2]), ...le16(f[3]), 0, 2, 2, 0x4c, 0x01, 0, 0x3b,
  ];
  const bmp = (w: number, h: number): number[] => [...asc('BM'), ...new Array<number>(12).fill(0), ...le32(40), ...le32(w), ...le32(h), 0, 0, 0, 0];
  const webpX = (w: number, h: number): number[] => [...asc('RIFF'), 0, 0, 0, 0, ...asc('WEBPVP8X'), 10, 0, 0, 0, 0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)];
  const webpL = (w: number, h: number): number[] => {
    const v = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14);
    return [...asc('RIFF'), 0, 0, 0, 0, ...asc('WEBPVP8L'), 0, 0, 0, 0, 0x2f, v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255, 0, 0, 0, 0, 0];
  };
  const app = (marker: number, len: number): number[] => [0xff, marker, ...be16(len), ...new Array<number>(len - 2).fill(0)];
  const sof = (w: number, h: number): number[] => [0xff, 0xc0, 0, 17, 8, ...be16(h), ...be16(w), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  const jpeg = (...segs: number[][]): number[] => [0xff, 0xd8, ...segs.flat(), 0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0, 0xff, 0xd9];
  const box = (type: string, ...body: number[][]): number[] => { const b = body.flat(); return [...be32(8 + b.length), ...asc(type), ...b]; };
  const full = (type: string, ...body: number[][]): number[] => box(type, [0, 0, 0, 0], ...body);
  const avif = (...items: number[][]): number[] => [
    ...box('ftyp', asc('avif'), be32(0), asc('mif1'), asc('miaf')),
    ...full('meta', full('hdlr', be32(0), asc('pict'), new Array<number>(13).fill(0)), box('iprp', box('ipco', ...items))),
    ...box('mdat', new Array<number>(16).fill(0)),
  ];
  const ispe = (w: number, h: number): number[] => full('ispe', be32(w), be32(h));

  it('reads PNG, GIF, BMP, WebP (VP8X, VP8L) and JPEG', async () => {
    expect(await dims(png(20000, 20000))).toEqual({ w: 20000, h: 20000 });
    expect(await dims(gif(640, 480))).toEqual({ w: 640, h: 480 });
    expect(await dims(bmp(800, -600))).toEqual({ w: 800, h: 600 });
    expect(await dims(webpX(5000, 4000))).toEqual({ w: 5000, h: 4000 });
    expect(await dims(webpL(1024, 768))).toEqual({ w: 1024, h: 768 });
    expect(await dims(jpeg(app(0xe1, 4), sof(4032, 3024)))).toEqual({ w: 4032, h: 3024 });
  });
  it('JPEG: reads on past large segments to the SOF (5 × 64KB APP2 before a 30000×30000 frame; the review case)', async () => {
    const big = jpeg(...new Array<number[]>(5).fill(app(0xe2, 0xffff)), sof(30000, 30000));
    expect(big.length).toBeGreaterThan(256 * 1024);
    expect(await dims(big)).toEqual({ w: 30000, h: 30000 });
    const decode = vi.fn(() => Promise.reject(new Error('should not decode')));
    vi.stubGlobal('createImageBitmap', decode);
    expect(await BROWSER_CONVERTER.convert(blob(big), imgOpt('WebP', 80, '元のまま'), () => {})).toEqual({ ok: false, ek: 'huge' });
    expect(decode).not.toHaveBeenCalled();
  });
  it('JPEG that cannot be read for sure is null: scan before the frame, broken length, height 0 (set later by DNL), cut short', async () => {
    expect(await dims([0xff, 0xd8, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0])).toBeNull();
    expect(await dims([0xff, 0xd8, 0xff, 0xe1, 0, 1, 0, 0])).toBeNull();
    expect(await dims(jpeg(sof(4000, 0)))).toBeNull();
    expect(await dims([0xff, 0xd8, ...app(0xe1, 100).slice(0, 50)])).toBeNull();
  });
  it('GIF: an image block larger than the screen counts (the largest of all)', async () => {
    expect(await dims(gif(10, 10, [0, 0, 30000, 20000]))).toEqual({ w: 30000, h: 20000 });
    expect(await dims(gif(100, 100, [90, 95, 20, 20]))).toEqual({ w: 110, h: 115 });
    // No image block: nothing that can be decoded for sure.
    expect(await dims([...asc('GIF89a'), ...le16(10), ...le16(10), 0, 0, 0, 0x3b])).toBeNull();
  });
  it('AVIF / HEIC: the size from ispe (the largest, e.g. a grid); without one it is null', async () => {
    expect(await dims(avif(ispe(1920, 1080)))).toEqual({ w: 1920, h: 1080 });
    expect(await dims(avif(ispe(512, 512), ispe(30000, 30000)))).toEqual({ w: 30000, h: 30000 });
    expect(await dims(avif(box('pixi', [3, 8, 8, 8])))).toBeNull();
    const heic = [...box('ftyp', asc('heic'), be32(0), asc('mif1'), asc('heic')), ...full('meta', box('iprp', box('ipco', ispe(4032, 3024))))];
    expect(await dims(heic)).toEqual({ w: 4032, h: 3024 });
    // A box longer than the file: broken.
    expect(await dims([...box('ftyp', asc('avif'), be32(0)), ...be32(9999), ...asc('meta')])).toBeNull();
  });
  it('a format whose size cannot be told (TIFF, SVG, unknown), or a 0 size, is refused without decoding, whatever the file size', async () => {
    const decode = vi.fn(() => Promise.reject(new Error('should not decode')));
    vi.stubGlobal('createImageBitmap', decode);
    for (const b of [[...asc('II*'), 0, 8, 0, 0, 0], asc('<svg xmlns="http://www.w3.org/2000/svg"/>'), [1, 2, 3], png(0, 10)]) {
      expect(await dims(b)).toBeNull();
      expect(await BROWSER_CONVERTER.convert(blob(b), imgOpt('WebP', 80, '元のまま'), () => {})).toEqual({ ok: false, ek: 'unk' });
    }
    expect(decode).not.toHaveBeenCalled();
    expect(ERR_TEXT.unk('WebP')).toBe('大きさを確かめられない画像のため読み込みません（PNG・JPEG・GIF・WebP・BMP・AVIF・HEIC に対応）');
    expect(fixOf(item({ st: 'err', ek: 'unk' }), 'WebP', '元のまま')).toEqual({ l: '選び直す', kind: 'repick' });
  });
  it('more than 40 million pixels or a side over 16384px is refused before decoding (no createImageBitmap)', async () => {
    expect([tooLarge({ w: 8000, h: 5000 }), tooLarge({ w: 8000, h: 5001 }), tooLarge({ w: 16385, h: 10 }), tooLarge({ w: 4032, h: 3024 })]).toEqual([false, true, true, false]);
    expect(IMG_PIXELS_MAX).toBe(40_000_000);
    const decode = vi.fn(() => Promise.reject(new Error('should not decode')));
    vi.stubGlobal('createImageBitmap', decode);
    const r = await BROWSER_CONVERTER.convert(blob(png(20000, 20000)), imgOpt('WebP', 80, '元のまま'), () => {});
    expect(r).toEqual({ ok: false, ek: 'huge' });
    expect(decode).not.toHaveBeenCalled();
    expect(fixOf(item({ st: 'err', ek: 'huge' }), 'WebP', '元のまま')).toEqual({ l: '選び直す', kind: 'repick' });
    expect(ERR_TEXT.huge('WebP')).toBe('画像が大きすぎるため読み込みません（4000万画素・一辺16384pxまで）');
  });
  it('the row picture (the original, which the browser also decodes) is added only after the size check passes', async () => {
    vi.useFakeTimers();
    const urls = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    fakeConverter();
    const { d } = dash();
    const huge = new File([Uint8Array.from(png(20000, 20000))], 'huge.png', { type: 'image/png' });
    const odd = new File([Uint8Array.from(asc('<svg/>'))], 'a.svg', { type: 'image/svg+xml' });
    void addFiles(d, 'imgconv', [huge, odd]);
    expect(itemsOf(d, 'imgconv').map(x => x.bg)).toEqual(['var(--fill)', 'var(--fill)']);
    await vi.runAllTimersAsync();
    expect(itemsOf(d, 'imgconv').map(x => x.ek)).toEqual(['huge', 'unk']);
    expect(itemsOf(d, 'imgconv').map(x => x.bg)).toEqual(['var(--fill)', 'var(--fill)']);
    expect(urls).not.toHaveBeenCalled();
    void addFiles(d, 'imgconv', [file('ok.png', 'image/png')]);
    await vi.runAllTimersAsync();
    expect(itemsOf(d, 'imgconv').at(-1)).toMatchObject({ st: 'done', bg: 'center / cover no-repeat url(blob:x)' });
  });
});
