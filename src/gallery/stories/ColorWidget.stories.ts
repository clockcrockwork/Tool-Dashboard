import type { Meta, StoryObj } from '@storybook/vue3-vite';
import ColorWidget from '../../widgets/color/ColorWidget.vue';
import type { ColorData } from '../../widgets/color/data';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; hue: number; sat: number; lit: number; veil: boolean; edit: boolean };

/**
 * カラーピッカー（`color`）。標準 3×2。色の見本＋カラーコード（押すとコピー）＋色相・彩度・明度のスライダー＋色相の見本5つ。
 * 最後の色は記録（区画 `w:color`）。
 */
const meta = {
  title: 'Widgets/ColorWidget',
  component: ColorWidget,
  tags: ['autodocs'],
  args: { w: 3, h: 2, hue: 205, sat: 55, lit: 52, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 2, max: 3, step: 1 }, description: '縦のマス数' },
    hue: { control: { type: 'range', min: 0, max: 360, step: 1 }, description: '色相' },
    sat: { control: { type: 'range', min: 0, max: 100, step: 1 }, description: '彩度' },
    lit: { control: { type: 'range', min: 0, max: 100, step: 1 }, description: '明度' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('color', (d, a) => {
      d.setData<ColorData>('color', { hue: Number(a.hue) || 0, sat: Number(a.sat) || 0, lit: Number(a.lit) || 0 });
      d.g.gs.veil = !!a.veil;
      d.setCfg('color', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { ColorWidget }, template: '<ColorWidget id="color" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 3×2（#4190c8）' };
export const Warm: Story = { name: '色相 28', args: { hue: 28 } };
export const Small: Story = { name: '小型 2×2', args: { w: 2 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
