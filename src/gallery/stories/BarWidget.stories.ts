import type { Meta, StoryObj } from '@storybook/vue3-vite';
import BarWidget from '../../widgets/bar/BarWidget.vue';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; veil: boolean; edit: boolean };

/** 棒グラフ（`bar`）。標準 3×2。見出し「集中時間」と合計、月〜日の7本（今日の棒だけ強い色）。見本の値で、記録・設定・通信なし。 */
const meta = {
  title: 'Widgets/BarWidget',
  component: BarWidget,
  tags: ['autodocs'],
  args: { w: 3, h: 2, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 1, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('bar', (d, a) => {
      d.g.gs.veil = !!a.veil;
      d.setCfg('bar', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { BarWidget }, template: '<BarWidget id="bar" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 3×2' };
export const Big: Story = { name: '横長 4×2', args: { w: 4, h: 2 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
