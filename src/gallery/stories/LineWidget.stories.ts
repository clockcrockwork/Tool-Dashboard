import type { Meta, StoryObj } from '@storybook/vue3-vite';
import LineWidget from '../../widgets/line/LineWidget.vue';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; veil: boolean; edit: boolean };

/** 折れ線グラフ（`line`）。標準 2×1。「訪問」の数と増減、12点の線と面。見本の値で、記録・設定・通信なし。 */
const meta = {
  title: 'Widgets/LineWidget',
  component: LineWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 1, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 1, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('line', (d, a) => {
      d.g.gs.veil = !!a.veil;
      d.setCfg('line', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { LineWidget }, template: '<LineWidget id="line" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×1' };
export const Big: Story = { name: '横長 4×1', args: { w: 4, h: 1 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
