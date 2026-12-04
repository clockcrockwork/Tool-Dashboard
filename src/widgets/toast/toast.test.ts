import { describe, expect, it } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { REGISTRY } from '../../app/registry/registry';
import { WIDGET_DATA } from '../index';
import { TOAST_FIRES } from './toast';

describe('トースト通知の発火ボタン', () => {
  it('three buttons with the prototype texts and kinds', () => {
    expect(TOAST_FIRES.map(f => [f.label, f.text, f.kind])).toEqual([
      ['お知らせを通知', 'お知らせ 1件', 'info'], ['完了を通知', '保存しました', 'ok'], ['警告を通知', '接続が不安定です', 'warn'],
    ]);
    expect(REGISTRY.toast).toMatchObject({ run: 'none', perm: [] });
    expect(REGISTRY.toast?.f.map(x => [x.k, x.d])).toEqual([['pos', '上'], ['dur', 3]]);
    expect(WIDGET_DATA.toast).toBeUndefined();
  });
  it('the shared toast reads 表示秒数 of this widget', () => {
    const later: number[] = [];
    const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, setTimeout: (_fn, ms) => { later.push(ms); return 0; } });
    d.setCfg('toast', 'dur', 6);
    const f = TOAST_FIRES[2]!;
    d.toast(f.text, f.kind);
    expect(d.ui.toasts.at(-1)).toMatchObject({ text: '接続が不安定です', kind: 'warn' });
    expect(later.at(-1)).toBe(6000);
  });
});
