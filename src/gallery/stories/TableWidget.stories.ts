import type { Meta, StoryObj } from '@storybook/vue3-vite';
import TableWidget from '../../widgets/table/TableWidget.vue';
import { initialTable, type TableFmt } from '../../widgets/table/table';
import { select, tableRec } from '../../widgets/table/status';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; fixR: number; fixC: number; fmt: TableFmt; sel: boolean; big: boolean; veil: boolean; edit: boolean };

/**
 * 表（`table`）。標準 3×3。セルを直接編集する表（Tab・Enter・矢印で移動、最後の行で Tab・Enter は行を足す）、行・列の追加と削除（元に戻すは
 * 消した行・列だけ）、固定行・固定列（0〜2）、書き出し（CSV・TSV・Markdown のコピーとファイル）。記録は非同期の記録の保存先（IndexedDB）。
 * 人前では隠すの既定はオン。帯の右端の「…」はその他メニュー。
 */
const meta = {
  title: 'Widgets/TableWidget',
  component: TableWidget,
  tags: ['autodocs'],
  args: { w: 3, h: 3, fixR: 1, fixC: 0, fmt: 'CSV', sel: false, big: false, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 2, max: 3, step: 1 }, description: '縦のマス数' },
    fixR: { control: { type: 'range', min: 0, max: 2, step: 1 }, description: '固定行' },
    fixC: { control: { type: 'range', min: 0, max: 2, step: 1 }, description: '固定列' },
    fmt: { control: 'inline-radio', options: ['CSV', 'TSV', 'MD'], description: '書き出す形式' },
    sel: { description: 'セル B3 を選んでいる（行と列の塗り）' },
    big: { description: '大きく表示' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す（既定オン）' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('table', (d, a) => {
      tableRec.set(d, 'table', { ...initialTable(), fixR: Number(a.fixR), fixC: Number(a.fixC), fmt: a.fmt as TableFmt });
      select(d, 'table', a.sel ? [2, 1] : null);
      d.ui.big = a.big ? 'table' : null;
      d.g.gs.veil = !!a.veil;
      d.setCfg('table', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { TableWidget }, template: '<TableWidget id="table" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 3×3' };
export const Selected: Story = { name: 'セルを選んでいる（固定列 1・Markdown）', args: { sel: true, fixC: 1, fmt: 'MD' } };
export const Small: Story = { name: '小型 2×2', args: { w: 2, h: 2 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
