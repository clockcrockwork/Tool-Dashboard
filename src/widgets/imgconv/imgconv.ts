/**
 * 画像変換 (imgconv) の計算. Prototype: Main.dc.html `icOpt()`, `icAdd()`, `icv` in `renderVals()`; 仕様書 13章.
 *
 * 一覧と画像は保存しない（実装ガイド 6章）。設定（形式・品質・長辺）は `cfg`。
 */
export type ImgFmt = 'WebP' | 'JPEG' | 'PNG' | 'AVIF';
export type ImgStep = 'wait' | 'read' | 'conv' | 'done' | 'err';
/** 失敗の種類: 読めない形式・大きすぎる（変換の途中）・縦横が上限を超える（読む前に断る）・書き出せない形式・元のファイルが無い. */
export type ImgErr = 'dec' | 'big' | 'huge' | 'unk' | 'fmt' | 'gone' | '';

export type ImgItem = Readonly<{
  id: string;
  /** File name; after conversion `on` is the output name. */
  n: string;
  sz: number;
  st: ImgStep;
  /** Progress 0–1 (by steps: 読み込み 15% → 変換 50% → 完了). */
  p: number;
  out: number;
  ow?: number;
  oh?: number;
  on?: string;
  er: string;
  ek: ImgErr;
  /** Settings it was converted with (`fmt/q/max`). */
  key: string;
  /** Thumbnail background (object URL of the source, or the sample's gradient). */
  bg: string;
  /** 見本（DEV の「見本で試す」）: not a real file; cannot be saved. */
  fake?: boolean;
}>;

export type ImgOpt = Readonly<{ fmt: ImgFmt; q: number; max: number; key: string; mime: string; ext: string }>;

export const IMG_FMTS: readonly ImgFmt[] = ['WebP', 'JPEG', 'PNG', 'AVIF'];
export const IMG_MAXES: readonly string[] = ['元のまま', '2048', '1280', '800'];
/** 一度に追加できる数 (仕様書 13章「ドロップ受け」). */
export const IMG_ADD_MAX = 30;
/** 一覧に置ける数（何度かに分けて足しても。画面の側で1件ずつ変換するので、レビュー 2026-12-04 #28）. */
export const IMG_LIST_MAX = 100;

const MIME: Readonly<Record<ImgFmt, string>> = { WebP: 'image/webp', JPEG: 'image/jpeg', PNG: 'image/png', AVIF: 'image/avif' };
const EXT: Readonly<Record<ImgFmt, string>> = { WebP: 'webp', JPEG: 'jpg', PNG: 'png', AVIF: 'avif' };

/** The options from the settings (prototype `icOpt`): quality 40–100 → 0.4–1, 長辺 0 = 元のまま. */
export function imgOpt(fmt: unknown, q: unknown, max: unknown): ImgOpt {
  const f = IMG_FMTS.includes(fmt as ImgFmt) ? fmt as ImgFmt : 'WebP';
  const qq = Math.min(100, Math.max(40, Number(q) || 80));
  const mx = typeof max === 'string' || typeof max === 'number' ? String(max) : '元のまま';
  return { fmt: f, q: qq / 100, max: Number(mx) || 0, key: f + '/' + String(qq) + '/' + mx, mime: MIME[f], ext: EXT[f] };
}

/** Output size: only shrinks (長辺の上限は縮めるときだけ). */
export function fitSize(w: number, h: number, max: number): { ow: number; oh: number; k: number } {
  const k = max && Math.max(w, h) > max ? max / Math.max(w, h) : 1;
  return { ow: Math.max(1, Math.round(w * k)), oh: Math.max(1, Math.round(h * k)), k };
}

/** The output name: the source name with the new extension. */
export const outName = (n: string, ext: string): string => n.replace(/\.[^.]+$/, '') + '.' + ext;

/** Which files are images (by type, or HEIC / HEIF / AVIF / WebP by name). */
export function isImageFile(f: Readonly<{ type?: string; name?: string }>): boolean {
  return /^image\//.test(f.type ?? '') || /\.(?:heic|heif|avif|webp)$/i.test(f.name ?? '');
}

/** 4.8 MB / 184 KB / 900 B (prototype `fmtB`). */
export function fmtB(n: number): string {
  return n < 1024 ? String(n) + ' B' : n < 1048576 ? String(Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
}
/** −61% / +12% / ±0% (prototype `pctF`). */
export function pctF(a: number, b: number): string {
  const p = a ? Math.round((b - a) / a * 100) : 0;
  return (p > 0 ? '+' : p < 0 ? '−' : '±') + String(Math.abs(p)) + '%';
}

/** The error kind from its text (prototype `ek`). */
export function errKind(it: ImgItem): ImgErr {
  if (it.st !== 'err') return '';
  if (it.ek) return it.ek;
  return /確かめられない/.test(it.er) ? 'unk' : /読み込めない/.test(it.er) ? 'dec' : /大きすぎ/.test(it.er) ? 'big' : /書き出せません/.test(it.er) ? 'fmt' : /元のファイル/.test(it.er) ? 'gone' : '';
}

export const ERR_TEXT: Readonly<Record<Exclude<ImgErr, ''>, (fmt: ImgFmt) => string>> = {
  dec: () => 'このブラウザでは読み込めない形式です',
  big: () => '変換できませんでした（画像が大きすぎる可能性があります）',
  huge: () => '画像が大きすぎるため読み込みません（4000万画素・一辺16384pxまで）',
  unk: () => '大きさを確かめられない画像のため読み込みません（PNG・JPEG・GIF・WebP・BMP・AVIF・HEIC に対応）',
  fmt: f => 'このブラウザは' + f + 'で書き出せません',
  gone: () => '元のファイルがありません。もう一度追加してください',
};

/** The next step offered on a failed row (仕様書 13章「変換」). */
export type ImgFix = Readonly<{ l: string; kind: 'repick' } | { l: string; kind: 'retry'; k: 'max' | 'fmt'; v: string }>;
export function fixOf(it: ImgItem, fmt: ImgFmt, max: string): ImgFix | null {
  const ek = errKind(it);
  if (ek === 'dec' || ek === 'gone' || ek === 'huge' || ek === 'unk') return { l: '選び直す', kind: 'repick' };
  const next = IMG_MAXES[IMG_MAXES.indexOf(max) + 1];
  if (ek === 'big' && next) return { l: '長辺' + next + 'pxでもう一度', kind: 'retry', k: 'max', v: next };
  const f2 = fmt === 'JPEG' ? 'PNG' : 'JPEG';
  if (ek === 'fmt') return { l: f2 + 'でもう一度', kind: 'retry', k: 'fmt', v: f2 };
  return null;
}

const busy = (x: ImgItem): boolean => x.st === 'wait' || x.st === 'read' || x.st === 'conv';
const STEP: Readonly<Record<string, string>> = { wait: '待機中', read: '読み込み中', conv: '変換中' };

/** A row of the list (prototype `icv.list`). */
export function rowView(x: ImgItem, side: boolean, fmt: ImgFmt, max: string): {
  n: string; meta: string; cls: string; bar: boolean; p: string; pv: string; pl: string; canDl: boolean; fix: ImgFix | null;
} {
  let meta: string;
  if (x.st === 'done') meta = fmtB(x.sz) + ' → ' + fmtB(x.out) + '（' + pctF(x.sz, x.out) + '）' + (side && x.ow ? '・' + String(x.ow) + '×' + String(x.oh) : '');
  else if (x.st === 'err') meta = x.er || '変換できませんでした';
  else meta = fmtB(x.sz) + '・' + (STEP[x.st] ?? '') + (x.st === 'conv' && x.ow ? '・' + String(x.ow) + '×' + String(x.oh) : '');
  const ek = errKind(x);
  if (ek === 'dec') meta = '読めない形式です。JPEGかPNGで選び直してください';
  return {
    n: x.st === 'done' && x.on ? x.on : x.n, meta, cls: x.st === 'err' ? 'err' : '',
    bar: busy(x), p: x.p.toFixed(3), pv: String(Math.round(x.p * 100)), pl: x.n + 'の進み具合',
    canDl: x.st === 'done', fix: fixOf(x, fmt, max),
  };
}

/** The summary line (「7.1 MB → 2.0 MB −71%　4件・失敗1」) and the overall progress. */
export function summary(items: readonly ImgItem[]): { main: string; pct: string; count: string; busy: boolean; p: number; done: number } {
  const done = items.filter(x => x.st === 'done');
  const inB = done.reduce((a, x) => a + x.sz, 0), outB = done.reduce((a, x) => a + x.out, 0);
  const busyN = items.filter(busy).length;
  const errN = items.filter(x => x.st === 'err').length;
  const p = items.length ? items.reduce((a, x) => a + (x.st === 'err' || x.st === 'done' ? 1 : x.p), 0) / items.length : 0;
  return {
    main: done.length ? fmtB(inB) + ' → ' + fmtB(outB) : busyN ? '変換中' : errN ? '変換できませんでした' : '',
    pct: done.length ? pctF(inB, outB) : '',
    count: (busyN ? String(items.length - busyN) + ' / ' : '') + String(items.length) + '件' + (errN ? '・失敗' + String(errN) : ''),
    busy: busyN > 0, p, done: done.length,
  };
}
