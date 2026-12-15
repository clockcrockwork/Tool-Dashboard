import { describe, expect, it } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { createRecords, memoryBackend } from '../../app/store/records';
import { fieldCheck, placeAnother, placementPick, selectOptions } from '../../app/store/sheets';
import { WIDGET_DATA } from '../index';
import { editCell, tableRec } from '../table/status';
import { manualReading, tableFor, useChartData } from './chart-feed';

const NOW = new Date(2026, 10, 19, 10, 24, 36).getTime();
function dash() {
  const records = createRecords(memoryBackend());
  return new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, now: () => NOW, records, setTimeout: () => 0 });
}

describe('グラフの取り先（P4a）', () => {
  it('既定は見本（今までの値と見た目）', () => {
    const d = dash();
    const s = effectScope();
    const data = s.run(() => useChartData(d, 'bar'));
    expect(data?.value).toEqual({ mode: 'sample' });
    s.stop();
  });

  it('手入力: 読めない項目があればグラフにしない', () => {
    expect(manualReading('月 3, 火 4')).toEqual({ state: 'ok', value: [{ label: '月', v: 3 }, { label: '火', v: 4 }] });
    expect(manualReading('月 3, 火')).toEqual({ state: 'err', note: '値を読めません（2つ目）' });
  });

  it('表: 最初の表を読み、表を変えるとグラフも変わる（書かない）', async () => {
    const d = dash();
    d.setCfg('bar', 'fd', '表');
    const s = effectScope();
    const data = s.run(() => useChartData(d, 'bar'));
    expect(data?.value).toEqual({ mode: 'feed', r: { state: 'load' } });
    await tableRec.ready(d, 'table');
    await nextTick();
    // The prototype's table: 品目・数量・単価, the 数量 column (B).
    expect(data?.value).toEqual({ mode: 'feed', r: { state: 'ok', value: [{ label: 'りんご', v: 3 }, { label: 'みかん', v: 5 }, { label: 'ぶどう', v: 1 }] } });
    editCell(d, 'table', 2, 1, '7');
    expect(data?.value.mode === 'feed' && data.value.r.value?.[1]).toEqual({ label: 'みかん', v: 7 });
    d.setCfg('bar', 'col', 'C');
    expect(data?.value.mode === 'feed' && data.value.r.value?.map(p => p.v)).toEqual([120, 80, 450]);
    d.setCfg('bar', 'col', '?');
    expect(data?.value).toEqual({ mode: 'feed', r: { state: 'err', note: '値の列を A〜ZZ で選んでください' } });
    s.stop();
  });

  it('「表」の選択肢は最初の表と表の配置。無くなった表は最初の表として扱う', () => {
    const d = dash();
    expect(placementPick(d, 'table', '')).toEqual([{ id: '', n: '最初の表', on: true }, expect.objectContaining({ id: 'table', on: false })]);
    d.setCfg('bar', 'tbl', 'table~9');
    expect(tableFor(d, 'bar')).toBe('table');
    expect(placementPick(d, 'table', 'table~9')[0]?.on).toBe(true);
  });

  it('表を読むグラフは、表が人前では隠すなら一緒に隠れる（レビュー #44）', () => {
    const d = dash();
    d.g.gs = { ...d.g.gs, veil: true };
    expect(d.veilOf('table')).toBe(true);
    expect(d.veilOf('bar')).toBe(false);
    expect(d.veiled('bar')).toBe(false); // 見本・手入力は表を読まない
    d.setCfg('bar', 'fd', '表');
    expect(d.sourcesOf('bar')).toEqual(['table']);
    expect(d.veiled('bar')).toBe(true);
    d.ui.peek = { ...d.ui.peek, bar: true };
    expect(d.veiled('bar')).toBe(false); // のぞき見はそのウィジェットだけ
    d.ui.peek = {};
    d.setCfg('table', 'veil', false);
    expect(d.veiled('bar')).toBe(false);
    d.setCfg('table', 'veil', true);
    d.setCfg('bar', 'fd', '手入力');
    expect(d.sourcesOf('bar')).toEqual([]);
    expect(d.veiled('bar')).toBe(false);
  });

  it('設定シートの「表」は選ぶメニュー、手入力の欄は読めない項目を番号で知らせる', () => {
    const d = dash();
    const id = placeAnother(d, 'bar', d.g.groups[0]?.id ?? '', true);
    d.ui.sel = id;
    expect(selectOptions(d, 'f:tbl').map(o => o.n)[0]).toBe('最初の表');
    selectOptions(d, 'f:tbl')[1]?.tap();
    expect(id && d.cfgOf(id, 'tbl')).toBe('table');
    expect(fieldCheck('bar', 'vals', '月 3, 火, 水 2', NOW).err).toMatch(/^2つ目の値を読めません/);
    expect(fieldCheck('bar', 'vals', '月 3, 火 4', NOW)).toEqual({ hint: '2個の値' });
    expect(fieldCheck('donut', 'vals', '3/0', NOW).err).toBeTruthy();
    expect(fieldCheck('line', 'col', 'B', NOW).err).toBeUndefined();
  });
});
