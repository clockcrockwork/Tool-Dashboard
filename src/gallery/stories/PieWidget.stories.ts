import type { Meta, StoryObj } from '@storybook/vue3-vite';
import PieWidget from '../../widgets/pie/PieWidget.vue';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; veil: boolean; edit: boolean };

/** 円グラフ（`pie`）。標準 2×1。仕事・学習・休憩の割合と凡例。見本の値で、記録・設定・通信なし。 */
const meta = {
  title: 'Widgets/PieWidget',
  component: PieWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 1, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 1, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('pie', (d, a) => {
      d.g.gs.veil = !!a.veil;
      d.setCfg('pie', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { PieWidget }, template: '<PieWidget id="pie" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×1' };
export const Big: Story = { name: '大きい 2×2', args: { w: 2, h: 2 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
