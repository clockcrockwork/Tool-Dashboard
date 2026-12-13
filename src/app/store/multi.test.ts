/**
 * P3e 複数置く: 名前で見分ける、既定は独立した記録、ほかの配置の記録を使うのは設定で選んだときだけ、外した配置は「ここにも置く」で
 * 先に戻る、メモの送り先を選ぶ（docs/lgd/p3.md「P3e 複数置く」）.
 */
import { describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { Dashboard, DATA_LIMITS } from './store';
import { memoryStore, widgetKey } from './persist';
import { NAME_KEY, NAME_MAX, SRC_KEY, checkField, cleanName } from './validate';
import { pickPlacement, placeAnother, placedOf, placementChoices, recordChoices, selectOptions, useRecordOf } from './sheets';
import { WIDGET_DATA } from '../../widgets';
import { appendToMemo } from '../../widgets/memo/append';
import type { MemoData } from '../../widgets/memo/data';

function make() {
  let t = 1_000_000;
  const store = memoryStore();
  const d = new Dashboard({ store, dataDefs: WIDGET_DATA, now: () => (t += 1000), setTimeout: () => 0 });
  return { d, store };
}
const text = (d: Dashboard, id: string): string => d.dataOf<MemoData>(id).text;
const lastToast = (d: Dashboard): string => d.ui.toasts.at(-1)?.text ?? '';

describe('名前（P3e）', () => {
  it('the first placement keeps the kind name; from the second on, the number is added', () => {
    const { d } = make();
    const id = d.addInstance('memo');
    expect(id).toBe('memo#2');
    expect(d.nameOf('memo')).toBe('メモ');
    expect(d.nameOf('memo#2')).toBe('メモ 2');
    expect(d.nameOf('clock')).toBe('時計');
  });
  it('a name of its own wins; empty goes back to the default; one line, trimmed, at most NAME_MAX characters', () => {
    const { d } = make();
    d.addInstance('memo');
    expect(d.setCfg('memo#2', NAME_KEY, '  買い物\n リスト ')).toBe(true);
    expect(d.nameOf('memo#2')).toBe('買い物 リスト');
    expect(d.setCfg('memo#2', NAME_KEY, 'あ'.repeat(NAME_MAX + 5))).toBe(true);
    expect(d.nameOf('memo#2')).toHaveLength(NAME_MAX);
    expect(d.setCfg('memo#2', NAME_KEY, '')).toBe(true);
    expect(d.nameOf('memo#2')).toBe('メモ 2');
  });
  it('only kinds that can be placed more than once have a name; only kinds that share have 「記録」', () => {
    expect(checkField('search', NAME_KEY, 'x')).toBeUndefined();
    expect(checkField('memo', NAME_KEY, 1)).toBeUndefined();
    expect(checkField('clock', NAME_KEY, '居間')).toBe('居間');
    expect(checkField('clock', SRC_KEY, 'clock')).toBeUndefined();
    expect(checkField('table', SRC_KEY, 'table')).toBeUndefined();
    expect(checkField('memo', SRC_KEY, 'memo#2')).toBe('memo#2');
    expect(checkField('memo', SRC_KEY, 'counter')).toBeUndefined();
    expect(checkField('memo', SRC_KEY, 'memo#x')).toBeUndefined();
    expect(checkField('memo', SRC_KEY, '')).toBe('');
  });
  it('the name is saved with the placement and read back', () => {
    const { d, store } = make();
    d.addInstance('counter');
    d.setCfg('counter#2', NAME_KEY, '腕立て');
    d.saveAllNow();
    expect(store.get(widgetKey('counter#2'))).toContain('腕立て');
    const d2 = new Dashboard({ store, dataDefs: WIDGET_DATA, now: () => 2_000_000, setTimeout: () => 0 });
    expect(d2.nameOf('counter#2')).toBe('腕立て');
  });
});

describe('記録（P3e: 既定は独立、使うのは設定で選んだときだけ）', () => {
  it('a new placement has its own record', () => {
    const { d } = make();
    d.setData<MemoData>('memo', { ...d.dataOf<MemoData>('memo'), text: 'A' });
    d.addInstance('memo');
    expect(text(d, 'memo#2')).not.toBe('A');
    expect(d.ownerOf('memo#2')).toBe('memo#2');
  });
  it('using another placement\'s record reads and writes that one; the own record stays and comes back', () => {
    const { d } = make();
    d.setData<MemoData>('memo', { ...d.dataOf<MemoData>('memo'), text: 'A' });
    d.addInstance('memo');
    d.setData<MemoData>('memo#2', { ...d.dataOf<MemoData>('memo#2'), text: 'B' });
    useRecordOf(d, 'memo#2', 'memo');
    expect(lastToast(d)).toBe('メモ 2 は「メモ」の記録を使います');
    expect(d.ownerOf('memo#2')).toBe('memo');
    expect(text(d, 'memo#2')).toBe('A');
    d.setData<MemoData>('memo#2', { ...d.dataOf<MemoData>('memo#2'), text: 'A2' });
    expect(text(d, 'memo')).toBe('A2');
    expect(d.sharersOf('memo')).toEqual(['memo#2']);
    useRecordOf(d, 'memo#2', 'memo#2');
    expect(lastToast(d)).toBe('メモ 2 は自分の記録に戻りました');
    expect(text(d, 'memo#2')).toBe('B');
    expect(text(d, 'memo')).toBe('A2');
  });
  it('「元に戻す」 undoes the choice', async () => {
    const { d } = make();
    const stop = d.start();
    d.addInstance('counter');
    await nextTick();
    useRecordOf(d, 'counter#2', 'counter');
    await nextTick();
    expect(d.ownerOf('counter#2')).toBe('counter');
    d.undo();
    await nextTick();
    expect(d.ownerOf('counter#2')).toBe('counter#2');
    stop();
  });
  it('one step only: a placement that others use cannot use another one, and a setting that no longer fits falls back', () => {
    const { d } = make();
    d.addInstance('memo');
    d.addInstance('memo');
    useRecordOf(d, 'memo#2', 'memo');
    // 「メモ」 is used by 「メモ 2」: nothing to choose for it.
    expect(recordChoices(d, 'memo')).toEqual([]);
    // 「メモ 3」 may use 「メモ」 (keeps its own), not 「メモ 2」 (uses another's).
    expect(recordChoices(d, 'memo#3').map(x => x.id)).toEqual(['memo#3', 'memo']);
    // Written by hand (an older file): 「メモ」 → 「メモ 3」 while 「メモ 2」 → 「メモ」: 「メモ 2」 uses its own again.
    d.setCfg('memo', SRC_KEY, 'memo#3');
    expect(d.ownerOf('memo')).toBe('memo#3');
    expect(d.ownerOf('memo#2')).toBe('memo#2');
    // The placement it names is gone: its own record.
    d.setCfg('memo', SRC_KEY, 'memo#9');
    expect(d.ownerOf('memo')).toBe('memo');
  });
  it('only memo, counter, habit and links can choose; nothing to choose with one placement', () => {
    const { d } = make();
    expect(recordChoices(d, 'memo')).toEqual([]);
    d.addInstance('clock');
    expect(recordChoices(d, 'clock#2')).toEqual([]);
    d.addInstance('links');
    expect(recordChoices(d, 'links#2').map(x => x.n)).toEqual(['このウィジェットの記録', '「クイックリンク」と同じ']);
  });
  it('the 「記録」 select menu lists the choices and sets it', () => {
    const { d } = make();
    d.addInstance('habit');
    // ハビット is not on a board for a new user (the first one is off), so its record is labelled so.
    Object.assign(d.ui, { edit: true, sel: 'habit#2', panel: 'widget' });
    const opts = selectOptions(d, 'src');
    expect(opts.map(o => [o.n, o.on])).toEqual([['このウィジェットの記録', true], ['「ハビット」と同じ（外しています）', false]]);
    opts[1]?.tap();
    expect(d.ownerOf('habit#2')).toBe('habit');
  });
});

describe('ここにも置く（P3e）', () => {
  it('places one more with its own record on the board, says so with 「元に戻す」', async () => {
    const { d } = make();
    const stop = d.start();
    const gid = d.g.groups[0]?.id ?? '';
    const id = placeAnother(d, 'memo', gid, true);
    await nextTick();
    expect(id).toBe('memo#2');
    expect(placedOf(d, 'memo')).toEqual(['memo', 'memo#2']);
    expect(d.ui.toasts.at(-1)).toMatchObject({ text: 'メモ 2 を「' + (d.g.groups[0]?.n ?? '') + '」に追加しました', act: { label: '元に戻す' } });
    d.undo();
    await nextTick();
    expect(placedOf(d, 'memo')).toEqual(['memo']);
    stop();
  });
  it('a placement taken off a board comes back first, with its record (外すのは削除ではない)', () => {
    const { d } = make();
    const gid = d.g.groups[0]?.id ?? '';
    placeAnother(d, 'memo', gid, true);
    d.setData<MemoData>('memo#2', { ...d.dataOf<MemoData>('memo#2'), text: 'keep' });
    d.unplace('memo#2');
    expect(placeAnother(d, 'memo', gid, true)).toBe('memo#2');
    expect(text(d, 'memo#2')).toBe('keep');
    expect(placeAnother(d, 'memo', gid, true)).toBe('memo#3');
  });
  it('a placement taken off while shown large comes back at its size (狭い画面のメモは書くと大きく表示)', () => {
    const { d } = make();
    placeAnother(d, 'memo', d.g.groups[0]?.id ?? '', true);
    Object.assign(d.ui, { big: 'memo#2', panel: 'none' });
    d.unplace('memo#2');
    expect(d.ui.big).toBeNull();
    Object.assign(d.ui, { big: 'memo' });
    d.unplace('memo#2');
    expect(d.ui.big).toBe('memo');
  });
  it('stops at DATA_LIMITS.placements with the reason', () => {
    const { d } = make();
    while (d.g.order.length < DATA_LIMITS.placements) d.g.order = [...d.g.order, 'memo#' + String(d.g.order.length + 100)];
    expect(placeAnother(d, 'memo', d.g.groups[0]?.id ?? '', true)).toBeNull();
    expect(lastToast(d)).toBe('ウィジェットは' + String(DATA_LIMITS.placements) + '個までです。これ以上置けません');
  });
});

describe('メモに送る・メモを開く（P3e: 2つ以上あるときだけ選ぶ）', () => {
  it('one memo on the boards: at once; two: the menu asks, named, and the chosen one is used', () => {
    const { d } = make();
    const got: string[] = [];
    const opened: string[] = [];
    pickPlacement(d, 'memo', k => { opened.push(k); }, id => { got.push(id); });
    expect(got).toEqual(['memo']);
    expect(opened).toEqual([]);
    d.addInstance('memo');
    pickPlacement(d, 'memo', k => { opened.push(k); }, id => { got.push(id); });
    expect(opened).toEqual(['pick']);
    const opts = selectOptions(d, 'pick');
    expect(opts.map(o => o.n)).toEqual(['メモ', 'メモ 2']);
    opts[1]?.tap();
    expect(got).toEqual(['memo', 'memo#2']);
  });
  it('a memo taken off a board is not offered; with none on a board, the first one', () => {
    const { d } = make();
    d.addInstance('memo');
    d.unplace('memo');
    const got: string[] = [];
    pickPlacement(d, 'memo', () => { throw new Error('no menu'); }, id => { got.push(id); });
    expect(got).toEqual(['memo#2']);
    d.unplace('memo#2');
    pickPlacement(d, 'memo', () => { throw new Error('no menu'); }, id => { got.push(id); });
    expect(got).toEqual(['memo#2', 'memo']);
  });
  it('appendToMemo adds to the chosen memo and names it', () => {
    const { d } = make();
    d.addInstance('memo');
    d.setCfg('memo#2', NAME_KEY, '買い物');
    expect(appendToMemo(d, 'ZZ-追加', 'memo#2')).toBe(true);
    expect(text(d, 'memo#2').endsWith('ZZ-追加')).toBe(true);
    expect(text(d, 'memo').includes('ZZ-追加')).toBe(false);
    expect(lastToast(d)).toBe('買い物の末尾に追加しました');
  });
});

describe('レビュー 2026-12-13 #41', () => {
  it('人前では隠す: a placement that uses a hidden record hides too, whatever its own setting (the switch stays its own)', () => {
    const { d } = make();
    d.addInstance('memo');
    d.g.gs = { ...d.g.gs, veil: true };
    d.setCfg('memo#2', 'veil', false);
    expect(d.veilOf('memo')).toBe(true);
    expect(d.veiled('memo#2')).toBe(false);
    useRecordOf(d, 'memo#2', 'memo');
    expect(d.veiled('memo#2')).toBe(true);
    expect(d.veilOf('memo#2')).toBe(false);
    // 「表示する」 on that placement still shows it.
    d.ui.peek = { 'memo#2': true };
    expect(d.veiled('memo#2')).toBe(false);
    d.ui.peek = {};
    useRecordOf(d, 'memo#2', 'memo#2');
    expect(d.veiled('memo#2')).toBe(false);
  });
  it('a loop left by another tab or a file: either 「記録」 choice takes effect and is true to the toast; the loop is undone', () => {
    const { d } = make();
    d.addInstance('memo');
    d.setCfg('memo', SRC_KEY, 'memo#2');
    d.setCfg('memo#2', SRC_KEY, 'memo');
    expect(d.ownerOf('memo')).toBe('memo');
    expect(d.ownerOf('memo#2')).toBe('memo#2');
    expect(recordChoices(d, 'memo#2').map(x => x.id)).toEqual(['memo#2', 'memo']);
    useRecordOf(d, 'memo#2', 'memo');
    expect(d.ownerOf('memo#2')).toBe('memo');
    expect(lastToast(d)).toBe('メモ 2 は「メモ」の記録を使います');
    expect(d.cfg.memo?.[SRC_KEY]).toBe('');
    // The other way: back to its own record clears 「記録」 even when it was not in effect.
    d.setCfg('memo', SRC_KEY, 'memo#2');
    expect(d.ownerOf('memo#2')).toBe('memo#2');
    useRecordOf(d, 'memo#2', 'memo#2');
    expect(d.cfg['memo#2']?.[SRC_KEY]).toBe('');
    expect(lastToast(d)).toBe('メモ 2 は自分の記録に戻りました');
    // The other half of the loop is cleared too, so メモ keeps showing its own record (next test).
    expect(d.ownerOf('memo')).toBe('memo');
  });
  it('a loop: back to its own record leaves the other placement showing what it showed (its idle 「記録」 is cleared)', () => {
    const { d } = make();
    d.addInstance('memo');
    d.setData<MemoData>('memo', { ...d.dataOf<MemoData>('memo'), text: 'A' });
    d.setData<MemoData>('memo#2', { ...d.dataOf<MemoData>('memo#2'), text: 'B' });
    d.setCfg('memo', SRC_KEY, 'memo#2');
    d.setCfg('memo#2', SRC_KEY, 'memo');
    useRecordOf(d, 'memo#2', 'memo#2');
    expect(text(d, 'memo')).toBe('A');
    expect(text(d, 'memo#2')).toBe('B');
    expect(d.cfg.memo?.[SRC_KEY]).toBe('');
    // A choice that is in effect is not touched.
    d.addInstance('memo');
    useRecordOf(d, 'memo#3', 'memo');
    useRecordOf(d, 'memo', 'memo');
    expect(d.ownerOf('memo#3')).toBe('memo');
  });
  it('one choice per record in 「どれに」; two placements with the same name get their automatic names too', () => {
    const { d } = make();
    d.addInstance('memo');
    d.addInstance('memo');
    useRecordOf(d, 'memo#2', 'memo');
    expect(placementChoices(d, 'memo')).toEqual(['memo', 'memo#3']);
    d.setCfg('memo#3', NAME_KEY, 'メモ');
    pickPlacement(d, 'memo', () => undefined, () => undefined);
    expect(selectOptions(d, 'pick').map(o => o.n)).toEqual(['メモ（メモ 1）', 'メモ（メモ 3）']);
  });
  it('a placement taken off a board is offered as a record with 「外しています」', () => {
    const { d } = make();
    d.addInstance('memo');
    d.unplace('memo');
    expect(recordChoices(d, 'memo#2').map(x => x.n)).toEqual(['このウィジェットの記録', '「メモ」と同じ（外しています）']);
  });
  it('names drop bidi controls and zero-width characters, and are not cut inside an emoji sequence', () => {
    expect(cleanName('a\u202Eb\u200Bc\u2066d\uFEFF')).toBe('abcd');
    const family = '👨\u200D👩\u200D👧';
    expect(cleanName('あ'.repeat(NAME_MAX - 1) + family + 'い')).toBe('あ'.repeat(NAME_MAX - 1) + family);
  });
});
