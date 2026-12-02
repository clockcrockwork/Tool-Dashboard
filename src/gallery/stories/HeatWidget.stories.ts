import type { Meta, StoryObj } from '@storybook/vue3-vite';
import HeatWidget from '../../widgets/heat/HeatWidget.vue';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; veil: boolean; edit: boolean };

/** ヒートマップ（`heat`）。標準 3×1。直近20週（140マス）の活動量を4段の濃さで。見本の値（決まった式）。 */
const meta = {
  title: 'Widgets/HeatWidget',
  component: HeatWidget,
  tags: ['autodocs'],
  args: { w: 3, h: 1, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 1, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('heat', (d, a) => {
      d.g.gs.veil = !!a.veil;
      d.setCfg('heat', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { HeatWidget }, template: '<HeatWidget id="heat" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 3×1' };
export const Big: Story = { name: '縦2 3×2', args: { w: 3, h: 2 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
