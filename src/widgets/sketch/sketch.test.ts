import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { WIDGET_DATA } from '../index';
import { POINTS_MAX, PATH_KEYS, PEN_DEFAULT, STROKES_MAX, TOTAL_POINTS_MAX, penTools, pointOf, readSketch, sketchRecord, strokePaths, type Stroke } from './sketch';
import { SKETCH_LOCKED, clearPad, clearWithUndo, ensurePad, padOf, setPen, strokeEnd, strokeMove, strokeStart, strokesKey, undoStroke } from './status';
import { IDBKeyRange, indexedDB } from 'fake-indexeddb';
import { createRecords, idbBackend, memoryBackend, memoryBus, toastRecordErrors, type RecordBackend, type RecordStore } from '../../app/store/records';

const T0 = new Date(2026, 10, 19, 10, 24, 36).getTime();
const make = (store = memoryStore(), records?: RecordStore): Dashboard => new Dashboard({ store, dataDefs: WIDGET_DATA, ...(records ? { records } : {}) });

beforeEach(() => { vi.useFakeTimers({ now: T0 }); });
afterEach(() => { vi.useRealTimers(); });

describe('スケッチの計算 (prototype penTools / pd)', () => {
  it('9 paths start at M0 0; a stroke joins its points, a single point draws a dot', () => {
    const p = strokePaths([{ k: 't1', p: ['1.0 2.0', '3.0 4.0'] }, { k: 'b2', p: ['5.0 6.0'] }, { k: 'zz', p: ['0 0'] }]);
    expect(Object.keys(p)).toEqual([...PATH_KEYS]);
    expect(p.t1).toBe('M0 0 M1.0 2.0 L3.0 4.0');
    expect(p.b2).toBe('M0 0 M5.0 6.0 l0.01 0');
    expect(p.a0).toBe('M0 0');
  });
  it('the bar: 3 widths in the pen colour, then 3 colours (default 普通の線・黒)', () => {
    const t = penTools(PEN_DEFAULT);
    expect(t.map(x => x.label)).toEqual(['細い線', '普通の線', '太い線', '黒のペン', '青のペン', 'オレンジのペン']);
    expect(t.filter(x => x.on).map(x => x.label)).toEqual(['普通の線', '黒のペン']);
    expect(penTools({ c: 'b', w: 2 }).slice(0, 3).map(x => x.bg)).toEqual(['var(--c2)', 'var(--c2)', 'var(--c2)']);
    expect(t[5]?.pen).toEqual({ c: 'b', w: 1 });
  });
  it('points are relative to the surface, one decimal', () => {
    expect(pointOf(110.04, 52.55, { left: 100, top: 50 })).toBe('10.0 2.5');
  });
});

describe('スケッチの線（通常・前面表示・全画面で同じ線、ペンは保存しない）', () => {
  it('draw, undo, clear with 元に戻す', () => {
    const d = make();
    setPen(d, 'sketch', { c: 'a', w: 2 });
    strokeStart(d, 'sketch', '1 1');
    strokeMove(d, 'sketch', '2 2');
    strokeEnd(d, 'sketch');
    strokeMove(d, 'sketch', '9 9');
    strokeStart(d, 'sketch', '3 3');
    strokeEnd(d, 'sketch');
    expect(padOf(d, 'sketch').strokes).toEqual([{ k: 'a2', p: ['1 1', '2 2'] }, { k: 'a2', p: ['3 3'] }]);
    undoStroke(d, 'sketch');
    expect(padOf(d, 'sketch').strokes).toHaveLength(1);
    clearWithUndo(d, 'sketch');
    expect(padOf(d, 'sketch').strokes).toEqual([]);
    expect(d.ui.toasts.map(t => t.text)).toEqual(['スケッチを消去しました']);
    strokeStart(d, 'sketch', '7 7');
    d.ui.toasts[0]?.act?.fn();
    expect(padOf(d, 'sketch').strokes.map(s => s.p[0])).toEqual(['1 1', '7 7']);
    expect(clearPad(make(), 'sketch')).toBeNull();
  });
  it('the same pad is read by every view of the placement; placements do not mix', () => {
    const d = make();
    const a = ensurePad(d, 'sketch');
    strokeStart(d, 'sketch', '1 1');
    expect(ensurePad(d, 'sketch')).toBe(a);
    expect(padOf(d, 'sketch').strokes).toHaveLength(1);
    expect(padOf(d, 'sketch#2').strokes).toHaveLength(0);
  });
  it('keeps at most STROKES_MAX strokes', () => {
    const d = make();
    for (let i = 0; i < STROKES_MAX + 5; i++) strokeStart(d, 'sketch', String(i) + ' 0');
    expect(padOf(d, 'sketch').strokes).toHaveLength(STROKES_MAX);
    expect(padOf(d, 'sketch').strokes[0]?.p[0]).toBe('5 0');
  });
  it('drawing writes nothing to the saved sections (localStorage); without a record store a reload starts empty', async () => {
    const store = memoryStore();
    const d = make(store);
    const stop = d.start();
    await nextTick();
    const before = store.keys().map(k => [k, store.get(k)]);
    strokeStart(d, 'sketch', '1 1');
    strokeMove(d, 'sketch', '2 2');
    strokeEnd(d, 'sketch');
    setPen(d, 'sketch', { c: 'b', w: 0 });
    await nextTick();
    expect(store.keys().map(k => [k, store.get(k)])).toEqual(before);
    expect(WIDGET_DATA.sketch).toBeUndefined();
    expect(padOf(make(store), 'sketch').strokes).toEqual([]);
    stop();
  });
});

// ---------- 保存（非同期の記録の保存先。利用者の決定 2026-11-29） ----------

/** Draws one stroke through `pts` and ends it (pointerup). */
function draw(d: Dashboard, id: string, ...pts: string[]): void {
  strokeStart(d, id, pts[0] ?? '0 0');
  for (const p of pts.slice(1)) strokeMove(d, id, p);
  strokeEnd(d, id);
}
/** A backend whose reads wait until `release()` (the saved strokes are being read). */
function slowBackend(init: Record<string, unknown> = {}): RecordBackend & { release: () => void; writes: number } {
  const be = memoryBackend(init);
  let open!: () => void;
  const gate = new Promise<void>((res) => { open = res; });
  const out = { ...be, writes: 0, release: () => { open(); } };
  out.get = key => gate.then(() => be.get(key));
  out.set = (key, v) => { out.writes++; return be.set(key, v); };
  return out;
}
const saved = async (rs: RecordStore, id = 'sketch'): Promise<unknown> => { await rs.settled(); return rs.get(strokesKey(id)); };

describe('スケッチの線の保存（IndexedDB の記録、`<配置ID>:strokes`）', () => {
  beforeEach(() => { vi.useRealTimers(); });

  it('タブ間（P3d）: 別のタブで描いた線が出て、書き戻さない。描いている途中には差し替えず、描き終わりは後勝ち', async () => {
    const be = memoryBackend();
    const ch = memoryBus();
    const ra = createRecords(be, { channel: ch() }), rb = createRecords(be, { channel: ch() });
    const a = make(memoryStore(), ra), b = make(memoryStore(), rb);
    const pa = ensurePad(a, 'sketch'), pb = ensurePad(b, 'sketch');
    await vi.waitFor(() => { expect(pa.loading || pb.loading).toBe(false); });
    draw(a, 'sketch', '1 1', '2 2');
    await vi.waitFor(() => { expect(pb.strokes).toEqual([{ k: 't1', p: ['1 1', '2 2'] }]); });
    await rb.settled();
    // B draws on top of A's line: both lines are saved.
    draw(b, 'sketch', '5 5');
    await vi.waitFor(() => { expect(pa.strokes.length).toBe(2); });
    expect(await saved(ra)).toEqual({ v: 1, strokes: [{ k: 't1', p: ['1 1', '2 2'] }, { k: 't1', p: ['5 5'] }] });
    // A clears: B is cleared too.
    clearPad(a, 'sketch');
    await vi.waitFor(() => { expect(pb.strokes).toEqual([]); });
    expect(pb.points).toBe(0);
  });
  it('タブ間（P3d）: 別のタブが読めない線（新しい版）を書いたら、一度だけ知らせて上書きしない。読める線に戻れば続ける', async () => {
    const be = memoryBackend();
    const ch = memoryBus();
    const ra = createRecords(be, { channel: ch() }), rb = createRecords(be, { channel: ch() });
    const a = make(memoryStore(), ra);
    const pa = ensurePad(a, 'sketch');
    await vi.waitFor(() => { expect(pa.loading).toBe(false); });
    draw(a, 'sketch', '1 1');
    await ra.settled();
    await rb.set(strokesKey('sketch'), { v: 99, strokes: [] });
    await vi.waitFor(() => { expect(a.ui.toasts.filter(t => t.text === SKETCH_LOCKED)).toHaveLength(1); });
    await rb.set(strokesKey('sketch'), { v: 99, strokes: [{ k: 't1', p: ['9 9'] }] });
    await rb.settled();
    await new Promise(r => setTimeout(r, 0));
    expect(a.ui.toasts.filter(t => t.text === SKETCH_LOCKED)).toHaveLength(1);
    // Drawing here does not write over the newer version.
    draw(a, 'sketch', '2 2');
    expect(await saved(ra)).toEqual({ v: 99, strokes: [{ k: 't1', p: ['9 9'] }] });
    await rb.set(strokesKey('sketch'), { v: 1, strokes: [{ k: 't1', p: ['3 3'] }] });
    await vi.waitFor(() => { expect(pa.strokes).toEqual([{ k: 't1', p: ['3 3'] }]); });
  });
  it('描き終わり・1つ戻す・すべて消去・元に戻すのたびに保存し、新しい Dashboard（再読み込み）で続きから描ける', async () => {
    const be = memoryBackend();
    const rs = createRecords(be);
    const d = make(memoryStore(), rs);
    const pad = ensurePad(d, 'sketch');
    expect(pad.loading).toBe(true);
    await vi.waitFor(() => { expect(pad.loading).toBe(false); });
    draw(d, 'sketch', '1 1', '2 2');
    // While drawing (before pointerup) nothing is written yet.
    strokeStart(d, 'sketch', '3 3');
    expect(await saved(rs)).toEqual({ v: 1, strokes: [{ k: 't1', p: ['1 1', '2 2'] }] });
    strokeEnd(d, 'sketch');
    expect(await saved(rs)).toEqual({ v: 1, strokes: [{ k: 't1', p: ['1 1', '2 2'] }, { k: 't1', p: ['3 3'] }] });
    undoStroke(d, 'sketch');
    expect(await saved(rs)).toEqual({ v: 1, strokes: [{ k: 't1', p: ['1 1', '2 2'] }] });
    clearWithUndo(d, 'sketch');
    expect(await saved(rs)).toBeUndefined();
    d.ui.toasts[0]?.act?.fn();
    expect(await saved(rs)).toEqual({ v: 1, strokes: [{ k: 't1', p: ['1 1', '2 2'] }] });
    // The pen is not saved.
    setPen(d, 'sketch', { c: 'a', w: 2 });
    expect(await saved(rs)).toEqual({ v: 1, strokes: [{ k: 't1', p: ['1 1', '2 2'] }] });

    // Reload: a new Dashboard on the same records reads them; drawing goes on from there.
    const d2 = make(memoryStore(), createRecords(be));
    const pad2 = ensurePad(d2, 'sketch');
    await vi.waitFor(() => { expect(pad2.loading).toBe(false); });
    expect(pad2.strokes).toEqual([{ k: 't1', p: ['1 1', '2 2'] }]);
    expect(pad2.pen).toEqual(PEN_DEFAULT);
    draw(d2, 'sketch', '5 5');
    await vi.waitFor(async () => { expect((await createRecords(be).get<{ strokes: Stroke[] }>(strokesKey('sketch')))?.strokes).toHaveLength(2); });
  });

  it('配置ごとに別の記録（sketch と sketch#2 は混ざらない）', async () => {
    const be = memoryBackend();
    const rs = createRecords(be);
    const d = make(memoryStore(), rs);
    ensurePad(d, 'sketch');
    ensurePad(d, 'sketch#2');
    await vi.waitFor(() => { expect(padOf(d, 'sketch').loading || padOf(d, 'sketch#2').loading).toBe(false); });
    draw(d, 'sketch', '1 1');
    draw(d, 'sketch#2', '9 9');
    await rs.settled();
    expect([...be.map.keys()].sort()).toEqual(['sketch#2:strokes', 'sketch:strokes']);
    expect((be.map.get('sketch#2:strokes') as { strokes: Stroke[] }).strokes).toEqual([{ k: 't1', p: ['9 9'] }]);
  });

  it('読み込み中に描いた線は、読み込んだ線の上に足す（順番が崩れない）。読み込み中は書かず、終わってから書く', async () => {
    const be = slowBackend({ 'sketch:strokes': sketchRecord([{ k: 'a0', p: ['1 1'] }, { k: 'b2', p: ['2 2'] }]) });
    const rs = createRecords(be);
    const d = make(memoryStore(), rs);
    const pad = ensurePad(d, 'sketch');
    expect(pad.loading).toBe(true);
    draw(d, 'sketch', '7 7', '8 8');
    // すべて消去 does nothing while reading (what is being read is not on screen yet).
    expect(clearPad(d, 'sketch')).toBeNull();
    strokeStart(d, 'sketch', '9 9');
    expect(be.writes).toBe(0);
    be.release();
    await vi.waitFor(() => { expect(pad.loading).toBe(false); });
    expect(pad.strokes.map(x => x.p[0])).toEqual(['1 1', '2 2', '7 7', '9 9']);
    // The stroke still being drawn goes on (it is the last one) and is written at its end.
    strokeMove(d, 'sketch', '9.5 9.5');
    expect(be.writes).toBe(0);
    strokeEnd(d, 'sketch');
    expect(((await saved(rs)) as { strokes: Stroke[] }).strokes.map(x => x.p)).toEqual([['1 1'], ['2 2'], ['7 7', '8 8'], ['9 9', '9.5 9.5']]);
  });

  it('読み込み中に描き終わった線は、読み込みが終わったときに書く', async () => {
    const be = slowBackend({ 'sketch:strokes': sketchRecord([{ k: 'a0', p: ['1 1'] }]) });
    const rs = createRecords(be);
    const d = make(memoryStore(), rs);
    const pad = ensurePad(d, 'sketch');
    draw(d, 'sketch', '7 7');
    be.release();
    await vi.waitFor(() => { expect(pad.loading).toBe(false); });
    expect(((await saved(rs)) as { strokes: Stroke[] }).strokes.map(x => x.p[0])).toEqual(['1 1', '7 7']);
  });

  it('IndexedDB（Dexie、fake-indexeddb）でも往復する', async () => {
    const name = 'lgd-sketch-test';
    const a = idbBackend({ name, indexedDB, IDBKeyRange });
    const d = make(memoryStore(), createRecords(a));
    const pad = ensurePad(d, 'sketch');
    await vi.waitFor(() => { expect(pad.loading).toBe(false); });
    setPen(d, 'sketch', { c: 'b', w: 2 });
    draw(d, 'sketch', '10.0 20.0', '30.5 40.5');
    await d.records?.settled();
    await a.close();
    const b = idbBackend({ name, indexedDB, IDBKeyRange });
    const d2 = make(memoryStore(), createRecords(b));
    const pad2 = ensurePad(d2, 'sketch');
    await vi.waitFor(() => { expect(pad2.loading).toBe(false); });
    expect(pad2.strokes).toEqual([{ k: 'b2', p: ['10.0 20.0', '30.5 40.5'] }]);
    await b.close();
  });

  it('上限: 線は 2,000 本、1本の点は 5,000、全体の点は 200,000（古い線から落とす）', () => {
    const d = make();
    for (let i = 0; i < 3; i++) {
      strokeStart(d, 'sketch', '0 0');
      for (let j = 1; j < POINTS_MAX + 10; j++) strokeMove(d, 'sketch', '0 0');
      strokeEnd(d, 'sketch');
    }
    const pad = padOf(d, 'sketch');
    expect(pad.strokes.map(x => x.p.length)).toEqual([POINTS_MAX, POINTS_MAX, POINTS_MAX]);
    expect(pad.points).toBe(3 * POINTS_MAX);
    // 40 full strokes = 200,000 points; one more point drops the oldest stroke.
    for (let i = 0; i < 37; i++) {
      strokeStart(d, 'sketch', String(i) + ' 0');
      for (let j = 1; j < POINTS_MAX; j++) strokeMove(d, 'sketch', '0 0');
      strokeEnd(d, 'sketch');
    }
    expect(pad.points).toBe(TOTAL_POINTS_MAX);
    expect(pad.strokes).toHaveLength(40);
    strokeStart(d, 'sketch', 'new 0');
    expect(pad.strokes).toHaveLength(40);
    expect(pad.points).toBe(TOTAL_POINTS_MAX - POINTS_MAX + 1);
    expect(pad.strokes[pad.strokes.length - 1]?.p).toEqual(['new 0']);
  });

  it('読み込んだ記録の検証: 知らない項目・壊れた線を捨て、上限を守る。ほかの版・壊れた値は読まない（locked）', () => {
    expect(readSketch(undefined)).toEqual({ state: 'none' });
    expect(readSketch({ v: 2, strokes: [] })).toEqual({ state: 'locked' });
    expect(readSketch('x')).toEqual({ state: 'locked' });
    expect(readSketch({ v: 1 })).toEqual({ state: 'locked' });
    expect(readSketch({ v: 1, strokes: [{ k: 't1', p: ['1 2', 'x', 3, '4.5 6.25'], q: 1 }, { k: 'zz', p: ['1 1'] }, { k: 'a0', p: [] }, null], extra: 1 }))
      .toEqual({ state: 'ok', strokes: [{ k: 't1', p: ['1 2', '4.5 6.25'] }] });
    const many = Array.from({ length: STROKES_MAX + 3 }, (_, i) => ({ k: 't0', p: [String(i) + ' 0'] }));
    const r = readSketch({ v: 1, strokes: many });
    expect(r.state === 'ok' && r.strokes.length).toBe(STROKES_MAX);
    expect(r.state === 'ok' && r.strokes[0]?.p[0]).toBe('3 0');
  });

  it('この版で読めない記録は上書きしない（メモリでは描ける）。知らせる', async () => {
    const be = memoryBackend({ 'sketch:strokes': { v: 9, strokes: 'future' } });
    const rs = createRecords(be);
    const d = make(memoryStore(), rs);
    const pad = ensurePad(d, 'sketch');
    await vi.waitFor(() => { expect(pad.loading).toBe(false); });
    expect(d.ui.toasts.map(t => t.text)).toEqual([SKETCH_LOCKED]);
    draw(d, 'sketch', '1 1');
    expect(pad.strokes).toHaveLength(1);
    await rs.settled();
    expect(be.map.get('sketch:strokes')).toEqual({ v: 9, strokes: 'future' });
  });

  it('失敗の知らせ: 書けないときは「スケッチを保存できませんでした」（重ねない）、読めないときは「スケッチを読み込めませんでした」で、読めなかった記録は上書きしない', async () => {
    const be = memoryBackend();
    be.set = () => Promise.reject(new DOMException('full', 'QuotaExceededError'));
    const d = make(memoryStore(), createRecords(be));
    if (d.records) toastRecordErrors(d.records, d);
    const pad = ensurePad(d, 'sketch');
    await vi.waitFor(() => { expect(pad.loading).toBe(false); });
    draw(d, 'sketch', '1 1');
    draw(d, 'sketch', '2 2');
    await d.records?.settled();
    expect(d.ui.toasts.map(t => t.text)).toEqual(['容量がいっぱいで、スケッチを保存できませんでした']);
    // Drawing goes on.
    expect(pad.strokes).toHaveLength(2);

    const be2 = memoryBackend({ 'sketch:strokes': sketchRecord([{ k: 't1', p: ['1 1'] }]) });
    be2.get = () => Promise.reject(new Error('broken'));
    let writes = 0;
    const inner = memoryBackend();
    be2.set = (k, v) => { writes++; return inner.set(k, v); };
    const d2 = make(memoryStore(), createRecords(be2));
    if (d2.records) toastRecordErrors(d2.records, d2);
    const pad2 = ensurePad(d2, 'sketch');
    await vi.waitFor(() => { expect(pad2.loading).toBe(false); });
    expect(d2.ui.toasts.map(t => t.text)).toEqual(['スケッチを読み込めませんでした']);
    draw(d2, 'sketch', '5 5');
    await d2.records?.settled();
    expect(writes).toBe(0);
    expect(be2.map.get('sketch:strokes')).toEqual(sketchRecord([{ k: 't1', p: ['1 1'] }]));
  });

  it('配置が並びから消えても線の記録は消さない（区画と同じく残す）', async () => {
    const be = memoryBackend();
    const rs = createRecords(be);
    const d = make(memoryStore(), rs);
    const pad = ensurePad(d, 'sketch');
    await vi.waitFor(() => { expect(pad.loading).toBe(false); });
    draw(d, 'sketch', '1 1');
    d.g.order = d.g.order.filter(id => id !== 'sketch');
    await rs.settled();
    expect(be.map.has('sketch:strokes')).toBe(true);
  });
});
