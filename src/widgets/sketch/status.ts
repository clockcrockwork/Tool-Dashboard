/**
 * スケッチの線とペン. 線は配置ごとに非同期の記録の保存先（`d.records`、IndexedDB。`src/app/store/records.ts`）に保存し、開いたとき・
 * 再読み込みのあとに読み込んで続きから描ける（利用者の決定 2026-11-29）。ペンの色と太さ、描いている途中かどうかは保存しない。
 *
 * - 描いている間の線は、置いた1個ごとに Dashboard の実行管理（`runtimeOf(d)`）にメモリで持つ（reactive な入れ物 `Pad` を最初に作り、
 *   中身を変える）。通常・前面表示・全画面（仕様書 2章「スケッチの絵は全画面にしても残る」）・置き場所の変更・一時利用で同じ線が見える。
 *   部品の setup で `ensurePad` を呼び、描画（computed）の中では `padOf` で読むだけにする。
 * - 読み込み: `ensurePad` が最初に入れ物を作るときに1度だけ読む（その配置を描く部品が開いたとき。Dexie もそのとき読み込まれる）。
 *   読み込み中も描ける。読み込みが終わったら、読み込んだ線を下に、読み込み中に描いた線をその上に足す（順番が崩れない）。
 *   読み込み中の「すべて消去」は何もしない（まだ出ていない線を消せないため）。「1つ戻す」は読み込み中に描いた線にだけ効く。
 * - 保存: 描き終わり（pointerup・pointercancel）、1つ戻す、すべて消去、その「元に戻す」のたびに、線全体を `<配置ID>:strokes` に書く
 *   （同じキーは後勝ち、`records.ts`）。読み込み中は書かない（読み込みが終わったときに、描いた線があれば書く）。線が無くなったら消す。
 * - 失敗: 書けない・読めないときは `records.onError` が知らせる（`main.ts`、トースト「スケッチを保存できませんでした」）。読み込みに
 *   失敗したとき・この版で読めない記録（ほかの版・壊れた値）のときは、その記録を上書きしないよう、このセッションの間は保存しない
 *   （メモリでは描ける）。読めない記録のときは「保存されたスケッチを読めません…」と知らせる。
 * - 保存先が無い Dashboard（`records: null`。ストーリー・一部のテスト）は、メモリだけ（再読み込みで消える）。
 * - タブ間・ファイルからの読み込み（P3d）: 保存先の `watch` が `<配置ID>:strokes` を知らせたら、線を読み直して差し替える（書き戻さない）。
 *   描いている途中は差し替えない（描き終わりに今の線を書き、後勝ち）。
 * - 書き出し（JSON、実装ガイド 5章）には P3d から入る（Dashboard の `exportAll`）。配置が並びから消えても（読み込み・元に戻す）線の記録は
 *   消さない（区画と同じく残す）。
 */
import { reactive } from 'vue';
import type { Dashboard } from '../../app/store/store';
import { runtimeOf } from '../../app/runtime/runtime';
import { PEN_DEFAULT, POINTS_MAX, TOTAL_POINTS_MAX, countPoints, readSketch, sketchRecord, trimStrokes, type Pen, type Stroke } from './sketch';

export type Pad = {
  strokes: Stroke[];
  pen: Pen;
  drawing: boolean;
  /** The saved strokes are being read (drawing goes on; they come in under what is drawn meanwhile). */
  loading: boolean;
  /** Points of all strokes (for the total limit). */
  points: number;
};

/** Per pad: whether it may write its record (false without a store, while a failed or unreadable record must be kept). */
const canSave = new WeakMap<Pad, boolean>();

/** The record key of a placement's strokes (starts with the placement ID, like every record key). */
export const strokesKey = (id: string): string => id + ':strokes';
export const SKETCH_LOCKED = '保存されたスケッチを読めません。上書きせずに残しています';

const isPad = (v: unknown): v is Pad => !!v && typeof v === 'object' && Array.isArray((v as Pad).strokes);

function load(d: Dashboard, id: string, pad: Pad): void {
  const rs = d.records;
  if (!rs) return;
  rs.get(strokesKey(id)).then((raw) => {
    const r = readSketch(raw);
    if (r.state === 'locked') {
      d.toast(SKETCH_LOCKED, 'warn');
    } else {
      canSave.set(pad, true);
      if (r.state === 'ok' && r.strokes.length) {
        const drawn = pad.strokes.splice(0, pad.strokes.length);
        pad.strokes.push(...r.strokes, ...drawn);
        pad.points = trimStrokes(pad.strokes);
      }
    }
    pad.loading = false;
    // Strokes drawn while reading are written now (with what was read under them).
    if (pad.strokes.length && !pad.drawing) save(d, id, pad);
  }, () => {
    // Reported by records.onError. The saved record is not written over in this session.
    pad.loading = false;
  });
}

/** Dashboards whose pads follow changes of their records made elsewhere (another tab, a file read here). */
const watching = new WeakSet<Dashboard>();

function follow(d: Dashboard): void {
  if (watching.has(d) || !d.records) return;
  watching.add(d);
  const rs = d.records;
  rs.watch((key) => {
    if (!key.endsWith(':strokes')) return;
    const id = key.slice(0, -':strokes'.length);
    const cur = runtimeOf(d).state<unknown>(id, null);
    if (!isPad(cur) || cur.loading || cur.drawing) return;
    const pad = cur;
    rs.get(key).then((raw) => {
      if (pad.drawing) return;
      const r = readSketch(raw);
      if (r.state === 'locked') {
        if (canSave.get(pad)) d.toast(SKETCH_LOCKED, 'warn');
        canSave.set(pad, false);
        return;
      }
      canSave.set(pad, true);
      pad.strokes.splice(0, pad.strokes.length, ...(r.state === 'ok' ? r.strokes : []));
      pad.points = trimStrokes(pad.strokes);
    }, () => { /* reported by records.onError */ });
  });
}

/** The placement's pad (created once, then changed in place; the saved strokes are read then). Call from a component's setup or an operation. */
export function ensurePad(d: Dashboard, id: string): Pad {
  follow(d);
  const rt = runtimeOf(d);
  const cur = rt.state<unknown>(id, null);
  if (isPad(cur)) return cur;
  const pad = reactive<Pad>({ strokes: [], pen: PEN_DEFAULT, drawing: false, loading: !!d.records, points: 0 });
  rt.set(id, pad);
  canSave.set(pad, false);
  load(d, id, pad);
  return pad;
}

/** Reads the pad without creating it (an empty one when none exists yet). */
export function padOf(d: Dashboard, id: string): Pad {
  const cur = runtimeOf(d).state<unknown>(id, null);
  return isPad(cur) ? cur : { strokes: [], pen: PEN_DEFAULT, drawing: false, loading: false, points: 0 };
}

/** Writes the strokes of the placement (not while reading, nor when the saved record must be kept). */
function save(d: Dashboard, id: string, pad: Pad): void {
  const rs = d.records;
  if (!rs || pad.loading || !canSave.get(pad)) return;
  const key = strokesKey(id);
  // Failures are reported through records.onError; the caller does not wait.
  const done = pad.strokes.length ? rs.set(key, sketchRecord(pad.strokes)) : rs.delete(key);
  void done.catch(() => {});
}

export function setPen(d: Dashboard, id: string, pen: Pen): void {
  ensurePad(d, id).pen = pen;
}

/** Starts a stroke at `pt` with the current pen. */
export function strokeStart(d: Dashboard, id: string, pt: string): void {
  const pad = ensurePad(d, id);
  pad.strokes.push({ k: pad.pen.c + String(pad.pen.w), p: [pt] });
  pad.points = trimStrokes(pad.strokes, pad.points + 1);
  pad.drawing = true;
}

/** Adds a point to the stroke being drawn (ignored when not drawing, or when the stroke is full). */
export function strokeMove(d: Dashboard, id: string, pt: string): void {
  const pad = ensurePad(d, id);
  const last = pad.strokes[pad.strokes.length - 1];
  if (!pad.drawing || !last || last.p.length >= POINTS_MAX) return;
  last.p.push(pt);
  pad.points++;
  if (pad.points > TOTAL_POINTS_MAX) pad.points = trimStrokes(pad.strokes, pad.points);
}

/** 描き終わり (pointerup / pointercancel): the stroke is saved. */
export function strokeEnd(d: Dashboard, id: string): void {
  const pad = ensurePad(d, id);
  if (!pad.drawing) return;
  pad.drawing = false;
  save(d, id, pad);
}

/** 1つ戻す. */
export function undoStroke(d: Dashboard, id: string): void {
  const pad = ensurePad(d, id);
  pad.drawing = false;
  const st = pad.strokes.pop();
  if (!st) return;
  pad.points -= st.p.length;
  save(d, id, pad);
}

/** すべて消去: returns what was cleared (for 「元に戻す」), or null when nothing was drawn (or the saved strokes are still being read). */
export function clearPad(d: Dashboard, id: string): Stroke[] | null {
  const pad = ensurePad(d, id);
  pad.drawing = false;
  if (!pad.strokes.length || pad.loading) return null;
  const cleared = pad.strokes.splice(0, pad.strokes.length);
  pad.points = 0;
  save(d, id, pad);
  return cleared;
}

/** 「元に戻す」 of すべて消去: the cleared strokes come back under what was drawn since. */
export function restoreStrokes(d: Dashboard, id: string, cleared: readonly Stroke[]): void {
  const pad = ensurePad(d, id);
  pad.strokes.unshift(...cleared);
  pad.points = trimStrokes(pad.strokes, countPoints(pad.strokes));
  save(d, id, pad);
}

/** すべて消去 with a 「元に戻す」 toast (消す操作に元に戻す、実装ガイド 4章の確認表). */
export function clearWithUndo(d: Dashboard, id: string): void {
  const cleared = clearPad(d, id);
  if (!cleared) return;
  d.toast('スケッチを消去しました', 'info', { label: '元に戻す', fn: () => { restoreStrokes(d, id, cleared); } });
}
