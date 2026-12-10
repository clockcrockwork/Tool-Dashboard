/**
 * 大きな記録の種類（`WIDGET_RECORDS`、P3d）: 書き出し・読み込みで通る値と断る値。どの末尾も、その種類が保存する形をそのまま通し、
 * 知らない項目は落とし、読めない値（別の版・形が違う）は undefined（そのファイルは読み込まない）。
 */
import { describe, expect, it } from 'vitest';
import { REGISTRY } from '../app/registry/registry';
import { WIDGET_RECORDS } from './records';
import { initialTable, tableRecord } from './table/table';
import { initialScripts, scriptsRecord } from './script/script';
import { initialShare, shareRecord } from './share/share';
import { chatRecord } from './chat/chat';
import { PATH_KEYS, sketchRecord } from './sketch/sketch';

/** A value each kind writes (`<kind>Record`), by key suffix. */
const SAVED: Readonly<Record<string, unknown>> = {
  table: tableRecord({ ...initialTable(), rows: [['a', 'b'], ['1', '2']] }),
  scripts: scriptsRecord(initialScripts()),
  items: shareRecord({ ...initialShare(), items: [{ id: 1, dir: 'in', kind: 'text', text: 'こんにちは', dev: '2台', via: '直接', t: 1, seen: false }] }),
  chat: chatRecord({ msgs: [{ id: 1, r: 'u', t: '質問' }, { id: 2, r: 'a', t: '答え' }], keep: true }),
  strokes: sketchRecord([{ k: PATH_KEYS[0] ?? '', p: ['1 2', '3.5 4'] }]),
};

describe('WIDGET_RECORDS', () => {
  it('names kinds of the registry; every suffix has a value written by its kind here', () => {
    for (const [suffix, rk] of Object.entries(WIDGET_RECORDS)) {
      expect(REGISTRY[rk.kind], suffix).toBeTruthy();
      expect(SAVED[suffix], suffix).toBeDefined();
    }
    expect(Object.keys(SAVED).sort()).toEqual(Object.keys(WIDGET_RECORDS).sort());
  });

  it.each(Object.keys(WIDGET_RECORDS))('%s: what the kind writes passes as it is', (suffix) => {
    expect(WIDGET_RECORDS[suffix]?.clean(structuredClone(SAVED[suffix]))).toEqual(SAVED[suffix]);
  });

  it.each(Object.keys(WIDGET_RECORDS))('%s: unknown fields are dropped', (suffix) => {
    const raw = { ...(SAVED[suffix] as object), extra: 'x' };
    expect(WIDGET_RECORDS[suffix]?.clean(raw)).toEqual(SAVED[suffix]);
  });

  it.each(Object.keys(WIDGET_RECORDS))('%s: another version or not a record is refused (undefined)', (suffix) => {
    const rk = WIDGET_RECORDS[suffix];
    expect(rk?.clean({ ...(SAVED[suffix] as object), v: 99 })).toBeUndefined();
    expect(rk?.clean('text')).toBeUndefined();
    expect(rk?.clean(null)).toBeUndefined();
  });

  it('only the chat keeps its record off by a setting (「会話を保存」)', () => {
    expect(Object.entries(WIDGET_RECORDS).filter(([, rk]) => rk.keepOff).map(([s, rk]) => [s, rk.keepOff])).toEqual([['chat', 'keep']]);
    expect(REGISTRY.chat?.f.some(f => f.k === 'keep')).toBe(true);
  });
});
