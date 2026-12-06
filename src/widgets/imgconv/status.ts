/**
 * 画像変換の一覧と操作（部品とテストで同じもの）. 登録の `run: 'request'`（要求実行）: 画像を追加する・「この設定でもう一度」・
 * 行の「もう一度」で、明示して変換を始める。1件ずつ順に処理する。
 *
 * - **一覧と画像は保存しない**（実装ガイド 6章）: 一覧は Dashboard の実行管理 `runtimeOf(d)` に配置ごとに置き（部品の作り直し・前面表示・
 *   一時利用を閉じる・外すでは消えず、変換も止めない）、元のファイル・作った object URL はメモリの Map だけ。区画・非同期の記録の保存先・
 *   書き出しには出ない。再読み込みで消える。行を外す・一覧を空にする・ページを閉じるときに object URL を解放する。
 * - 古い結果を捨てる: 行が待機に戻るたびに世代（`gen`）を進め、変換の途中で行が外された・やり直された（世代が変わった）ら結果を捨てる。
 * - 形式・品質・長辺は設定（`cfg`）。行の「JPEGでもう一度」「長辺2048pxでもう一度」は設定を変えてその行だけやり直す（プロトタイプ `icRetry`）。
 * - 「見本で試す」はプロトタイプ専用（開発用のビルドだけ。`sample.ts`）。
 * - 行の小さな絵（元の画像）もブラウザが展開するので、縦横を確かめて上限の中と分かってから付ける。確かめられない・大きすぎる画像は、
 *   絵も付けず、変換もしない（レビュー 2026-12-05 #28）。
 */
import type { Dashboard } from '../../app/store/store';
import { runtimeOf } from '../../app/runtime/runtime';
import { imgConverter } from './convert';
import { imageDims, tooLarge } from './dims';
import { ERR_TEXT, IMG_ADD_MAX, IMG_LIST_MAX, imgOpt, isImageFile, outName, type ImgItem, type ImgOpt } from './imgconv';
import type { SampleSpec } from './sample';

type Mem = { disposed: boolean; files: Map<string, Blob>; thumbs: Map<string, string>; outs: Map<string, string>; gen: Map<string, number>; specs: Map<string, SampleSpec>; busy: boolean; seq: number };
const mems = new WeakMap<Dashboard, Map<string, Mem>>();
function mem(d: Dashboard, id: string): Mem {
  let m = mems.get(d);
  if (!m) { m = new Map(); mems.set(d, m); }
  let x = m.get(id);
  if (!x) { x = { disposed: false, files: new Map(), thumbs: new Map(), outs: new Map(), gen: new Map(), specs: new Map(), busy: false, seq: 0 }; m.set(id, x); }
  return x;
}

/**
 * The run state in the runtime: the rows, and `phase: 'run'` while a row waits or converts (a reload names 「画像の変換」 as
 * what it stops, `runtimeOf(d).busy()`; 利用者の決定 2026-11-30).
 */
export type ImgRun = Readonly<{ phase: 'run' | 'idle'; label: string; items: readonly ImgItem[] }>;
export const IMG_BUSY_LABEL = '画像の変換';
const busyRow = (x: ImgItem): boolean => x.st === 'wait' || x.st === 'read' || x.st === 'conv';
export const itemsOf = (d: Dashboard, id: string): readonly ImgItem[] => runtimeOf(d).state<ImgRun | null>(id, null)?.items ?? [];
const setItems = (d: Dashboard, id: string, items: readonly ImgItem[]): void => {
  runtimeOf(d).set(id, { phase: items.some(busyRow) ? 'run' : 'idle', label: IMG_BUSY_LABEL, items } satisfies ImgRun);
};
export const optOf = (d: Dashboard, id: string): ImgOpt => imgOpt(d.cfgOf(id, 'fmt'), d.cfgOf(id, 'q'), d.cfgOf(id, 'max'));

/** Puts a row (back) in the queue under a new generation. */
function requeue(m: Mem, x: ImgItem): ImgItem {
  m.gen.set(x.id, (m.gen.get(x.id) ?? 0) + 1);
  return { ...x, st: 'wait', p: 0, er: '', ek: '', out: 0 };
}

/** Updates row `iid` only while it is still there in generation `g`. False: gone or redone (the caller stops). */
function updater(d: Dashboard, id: string, iid: string, g: number): (p: Partial<ImgItem>) => boolean {
  return (p) => {
    const m = mem(d, id);
    const items = itemsOf(d, id);
    if (m.gen.get(iid) !== g || !items.some(x => x.id === iid)) return false;
    setItems(d, id, items.map(x => (x.id === iid ? { ...x, ...p } : x)));
    return true;
  };
}

const free = (u: string | undefined): void => { if (u) { try { URL.revokeObjectURL(u); } catch { /* gone */ } } };
/** Releases the output URL of a row, and with `all` its thumbnail and file too. */
function revoke(m: Mem, iid: string, all = true): void {
  free(m.outs.get(iid));
  m.outs.delete(iid);
  if (!all) return;
  free(m.thumbs.get(iid));
  m.thumbs.delete(iid);
  m.files.delete(iid);
  m.specs.delete(iid);
  m.gen.delete(iid);
}

async function convertOne(d: Dashboard, id: string, it: ImgItem): Promise<void> {
  const m = mem(d, id);
  const o = optOf(d, id);
  const up = updater(d, id, it.id, m.gen.get(it.id) ?? 0);
  const spec = m.specs.get(it.id);
  if (spec) {
    if (import.meta.env.DEV) { const s = await import('./sample'); await s.fakeRun(spec, it, o, up); }
    return;
  }
  const f = m.files.get(it.id);
  if (!f) { up({ st: 'err', p: 0, ek: 'gone', er: ERR_TEXT.gone(o.fmt), key: o.key }); return; }
  if (!up({ st: 'read', p: 0.15, key: o.key, er: '', ek: '' })) return;
  const dim = await imageDims(f);
  if (!dim || tooLarge(dim)) {
    const ek = dim ? 'huge' : 'unk';
    up({ st: 'err', p: 0, ek, er: ERR_TEXT[ek](o.fmt) });
    return;
  }
  if (!m.thumbs.has(it.id)) {
    let th = '';
    try { th = URL.createObjectURL(f); } catch { /* no URL here */ }
    if (th) {
      if (up({ bg: 'center / cover no-repeat url(' + th + ')' })) m.thumbs.set(it.id, th);
      else { free(th); return; }
    }
  }
  const r = await imgConverter().convert(f, o, s => { up({ st: 'conv', p: 0.5, ow: s.ow, oh: s.oh }); });
  if (!r.ok) { up({ st: 'err', p: 0, ek: r.ek, er: ERR_TEXT[r.ek](o.fmt) }); return; }
  const url = URL.createObjectURL(r.blob);
  if (!up({ st: 'done', p: 1, out: r.blob.size, on: outName(it.n, o.ext) })) { free(url); return; }
  // An earlier output of this row (converted again) is released.
  revoke(m, it.id, false);
  m.outs.set(it.id, url);
}

/** Processes waiting rows one by one (prototype `icPump`). */
export function pump(d: Dashboard, id: string): Promise<void> {
  const m = mem(d, id);
  if (m.busy) return Promise.resolve();
  const it = itemsOf(d, id).find(x => x.st === 'wait');
  if (!it) return Promise.resolve();
  m.busy = true;
  const next = (): Promise<void> => { m.busy = false; return pump(d, id); };
  return convertOne(d, id, it).then(next, next);
}

/** The output URL of a converted row (save). */
export const outUrl = (d: Dashboard, id: string, iid: string): string | undefined => mem(d, id).outs.get(iid);

/** 画像を追加 (drop or the file picker, prototype `icAdd`): non-images are left out (told), at most 30 at once. */
export function addFiles(d: Dashboard, id: string, files: readonly File[]): Promise<void> {
  const imgs = files.filter(isImageFile);
  if (files.length > imgs.length) d.toast('画像ではないファイルを除きました（' + String(files.length - imgs.length) + '件）', 'info');
  if (!imgs.length) return Promise.resolve();
  const room = IMG_LIST_MAX - itemsOf(d, id).length;
  if (room <= 0) { d.toast('一覧に置けるのは' + String(IMG_LIST_MAX) + '件までです。保存したものを消してから追加してください', 'warn'); return Promise.resolve(); }
  if (imgs.length > IMG_ADD_MAX) d.toast('一度に追加できるのは30件までです', 'info');
  else if (imgs.length > room) d.toast('一覧に置けるのは' + String(IMG_LIST_MAX) + '件までです（' + String(room) + '件を追加）', 'info');
  const m = mem(d, id);
  if (!m.disposed) {
    // The placement leaves the order (reading a file, undo) or the runtime stops: the URLs are released.
    m.disposed = true;
    runtimeOf(d).onDispose(id, () => { releaseAll(d, id); m.disposed = false; });
  }
  const add = imgs.slice(0, Math.min(IMG_ADD_MAX, room)).map((f): ImgItem => {
    const iid = 'i' + d.now().toString(36) + String(m.seq++);
    m.files.set(iid, f);
    m.gen.set(iid, 1);
    // No picture yet: it is added once the size is checked (convertOne).
    return { id: iid, n: f.name || '画像', sz: f.size, st: 'wait', p: 0, out: 0, er: '', ek: '', key: '', bg: 'var(--fill)' };
  });
  setItems(d, id, [...itemsOf(d, id), ...add]);
  return pump(d, id);
}

/** 見本で試す (prototype only: development builds). */
export async function imgSample(d: Dashboard, id: string): Promise<void> {
  if (!import.meta.env.DEV) return;
  const { sampleItems } = await import('./sample');
  const m = mem(d, id);
  const add = sampleItems(d.now().toString(36)).map(({ item, spec }) => { m.specs.set(item.id, spec); m.gen.set(item.id, 1); return item; });
  setItems(d, id, [...itemsOf(d, id), ...add]);
  await pump(d, id);
}

/** この設定でもう一度: done / failed rows converted with other settings. */
export function rerunChanged(d: Dashboard, id: string): Promise<void> {
  const key = optOf(d, id).key;
  const m = mem(d, id);
  setItems(d, id, itemsOf(d, id).map(x => ((x.st === 'done' || x.st === 'err') && x.key && x.key !== key ? requeue(m, x) : x)));
  return pump(d, id);
}
export function canRerun(d: Dashboard, id: string): boolean {
  const key = optOf(d, id).key;
  return itemsOf(d, id).some(x => (x.st === 'done' || x.st === 'err') && !!x.key && x.key !== key);
}

/** A failed row's 「…でもう一度」: changes the setting and redoes that row only (prototype `icRetry`). */
export function retryWith(d: Dashboard, id: string, iid: string, k: 'max' | 'fmt', v: string): Promise<void> {
  d.setCfg(id, k, v);
  const m = mem(d, id);
  setItems(d, id, itemsOf(d, id).map(x => (x.id === iid ? requeue(m, x) : x)));
  return pump(d, id);
}

/** 一覧から外す (the conversion of that row is dropped; its URLs are released). */
export function removeItem(d: Dashboard, id: string, iid: string): void {
  revoke(mem(d, id), iid);
  setItems(d, id, itemsOf(d, id).filter(x => x.id !== iid));
}

/** 一覧を空にする. */
export function clearItems(d: Dashboard, id: string): void {
  const m = mem(d, id);
  for (const x of itemsOf(d, id)) revoke(m, x.id);
  setItems(d, id, []);
  d.toast('一覧を空にしました', 'info');
}

function download(url: string, name: string): boolean {
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    return true;
  } catch { return false; }
}

/** 保存 of a row (a download). */
export function saveItem(d: Dashboard, id: string, iid: string): void {
  const it = itemsOf(d, id).find(x => x.id === iid);
  if (!it || it.st !== 'done') return;
  if (it.fake) { d.toast('見本なので保存できません', 'info'); return; }
  const url = outUrl(d, id, iid);
  if (!url || !download(url, it.on ?? it.n)) d.toast('保存できませんでした', 'warn');
}

/**
 * すべて保存: one download every 350 ms. The browser does not tell whether a download was kept, so the toast says that the
 * downloads were started (the prototype says 「N件を保存しました」; docs/lgd/deferred.md).
 */
export function saveAll(d: Dashboard, id: string): void {
  const real = itemsOf(d, id).filter(x => x.st === 'done' && !x.fake);
  if (!real.length) { d.toast('見本なので保存できません', 'info'); return; }
  real.forEach((x, i) => { setTimeout(() => { saveItem(d, id, x.id); }, i * 350); });
  setTimeout(() => { d.toast(String(real.length) + '件の保存を始めました', 'ok'); }, real.length * 350);
}

/** Releases every URL of the placement (the page closes). */
export function releaseAll(d: Dashboard, id: string): void {
  const m = mem(d, id);
  for (const iid of new Set([...m.thumbs.keys(), ...m.outs.keys()])) revoke(m, iid);
}

/** Stories and tests: show rows as they are (nothing converts). */
export function showItems(d: Dashboard, id: string, items: readonly ImgItem[]): void {
  setItems(d, id, items);
}
