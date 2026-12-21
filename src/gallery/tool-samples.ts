/**
 * 道具の後半（P2d-2）の状態の見本: Storybook のストーリーと Design Pattern Gallery の12章で同じものを使う。
 * どれも見本の値を状態に入れて描くだけで、コードの実行・画像の変換・送受信はしない。
 */
import { PENDING_TEXT } from '../widgets/script/engine';
import type { ScriptRunState } from '../widgets/script/status';
import type { ImgItem } from '../widgets/imgconv/imgconv';
import { sampleShare, type ShareItem } from '../widgets/share/share';
import { FIXED_NOW } from './dash';

export type ScriptState = 'idle' | 'run' | 'done' | 'fail' | 'cancel' | 'noin' | 'pending';
export type ImgState = 'empty' | 'busy' | 'done' | 'err';
export type ShareState = 'sample' | 'empty' | 'unread' | 'request' | 'unsent';

const job = { id: 'sc5', input: 'https://example.com/search?q=liquid+glass&lang=ja', inSrc: '手入力', via: 'btn' as const };
const info = { k: 'info' as const, x: '入力: 手入力（49文字）', t: 0 };
/**
 * 状態の見本（実行はしない。結果・エラーは見本の値を状態に入れて描くだけ）。アプリの ▶ は別の realm で実行する（`sandbox.ts`、P4e）。`pending` は実行環境が無いとき（`PENDING_ENGINE`）の見本。
 */
export const SCRIPT_STATES: Readonly<Record<ScriptState, Partial<ScriptRunState>>> = {
  idle: {},
  run: { phase: 'run', of: 'sc5', run: 1, started: FIXED_NOW - 1200, logs: [info], last: job },
  done: { phase: 'done', of: 'sc5', run: 1, el: 3, logs: [info, { k: 'log', x: 'ホスト example.com', t: 1 }], res: { x: 'q = liquid glass\nlang = ja', raw: 'q = liquid glass\nlang = ja', ty: 'string' }, last: job },
  fail: { phase: 'fail', of: 'sc4', run: 1, el: 2, logs: [{ k: 'log', x: '件数 3', t: 1 }], err: { x: 'ReferenceError: sep is not defined', ln: 4 }, last: { ...job, id: 'sc4', input: '', inSrc: '' } },
  cancel: { phase: 'cancel', of: 'sc3', el: 1500, logs: [], last: { ...job, id: 'sc3', input: '', inSrc: '' } },
  noin: { phase: 'noin', of: 'sc1', inErr: '文字が選ばれていません' },
  pending: { phase: 'pending', of: 'sc5', run: 1, el: 1, logs: [info], err: { x: PENDING_TEXT, ln: 0 }, last: job },
};
export const SCRIPT_OF: Readonly<Record<ScriptState, string>> = { idle: '', run: 'sc5', done: 'sc5', fail: 'sc4', cancel: 'sc3', noin: 'sc1', pending: 'sc5' };

const MB = 1048576;
const row = (o: Partial<ImgItem> & { id: string; n: string }): ImgItem => ({ sz: 2 * MB, st: 'done', p: 1, out: 0, er: '', ek: '', key: 'WebP/80/元のまま', bg: 'linear-gradient(160deg, var(--w1), var(--w4))', fake: true, ...o });
/** 見本の行（変換はしない。部品シート 13章の見本と同じ値）. */
export const IMG_ROWS: Readonly<Record<ImgState, ImgItem[]>> = {
  empty: [],
  busy: [
    row({ id: 'a', n: '海辺.jpg', sz: 4.8 * MB, st: 'conv', p: 0.56, ow: 4032, oh: 3024 }),
    row({ id: 'b', n: 'ロゴ.png', sz: 184 * 1024, st: 'wait', p: 0, bg: 'linear-gradient(160deg, var(--w2), var(--w3))' }),
  ],
  done: [
    row({ id: 'a', n: '海辺.jpg', sz: 4.8 * MB, out: 1.3 * MB, on: '海辺.webp', ow: 4032, oh: 3024 }),
    row({ id: 'b', n: 'ロゴ.png', sz: 184 * 1024, out: 71 * 1024, on: 'ロゴ.webp', ow: 1024, oh: 1024, bg: 'linear-gradient(160deg, var(--w2), var(--w3))' }),
  ],
  err: [
    row({ id: 'a', n: '海辺.jpg', sz: 4.8 * MB, out: 1.3 * MB, on: '海辺.webp', ow: 4032, oh: 3024 }),
    row({ id: 'c', n: 'IMG_2041.heic', sz: 3.2 * MB, st: 'err', p: 0, ek: 'dec', er: 'このブラウザでは読み込めない形式です', bg: 'var(--fill2)' }),
    row({ id: 'd', n: '写真.png', sz: 2.1 * MB, st: 'err', p: 0, ek: 'fmt', er: 'このブラウザはAVIFで書き出せません', key: 'AVIF/80/元のまま' }),
  ],
};

/** プロトタイプの見本の2行（本実装の最初の一覧は空。利用者の決定 2026-11-30）. */
const base = sampleShare(FIXED_NOW).items;
export const SHARE_LISTS: Readonly<Record<ShareState, ShareItem[]>> = {
  sample: base,
  empty: [],
  unread: [{ id: 3, dir: 'in', kind: 'text', text: '駅前の店、19時に予約しました', dev: 'iPhone', via: '直接', t: FIXED_NOW - 60000, seen: false }, ...base],
  request: [{ id: 4, dir: 'in', kind: 'img', text: '', name: 'スクリーンショット.png', dev: 'Galaxy Tab', via: 'LocalSend', t: FIXED_NOW, seen: false, pending: true }, ...base],
  unsent: [{ id: 5, dir: 'out', kind: 'text', text: '駅に着きました', dev: '2台', via: '未送信', t: FIXED_NOW, seen: true }, ...base],
};
