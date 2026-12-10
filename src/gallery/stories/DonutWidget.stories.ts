import type { Meta, StoryObj } from '@storybook/vue3-vite';
import DonutWidget from '../../widgets/donut/DonutWidget.vue';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; veil: boolean; edit: boolean };

/** ドーナツグラフ（`donut`）。標準 1×1。TODO の「済み / 全部」の割合（最初の TODO の記録を読むだけ）。 */
const meta = {
  title: 'Widgets/DonutWidget',
  component: DonutWidget,
  tags: ['autodocs'],
  args: { w: 1, h: 1, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 1, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('donut', (d, a) => {
      d.g.gs.veil = !!a.veil;
      d.setCfg('donut', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { DonutWidget }, template: '<DonutWidget id="donut" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 1×1' };
export const Big: Story = { name: '大きい 2×2', args: { w: 2, h: 2 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
