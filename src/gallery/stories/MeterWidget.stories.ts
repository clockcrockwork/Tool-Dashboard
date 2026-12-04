import type { Meta, StoryObj } from '@storybook/vue3-vite';
import MeterWidget from '../../widgets/meter/MeterWidget.vue';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; veil: boolean; edit: boolean };

/**
 * メーター（`meter`）。標準 2×1。端末の状態（バッテリー・このサイトの保存領域・このページのメモリ）を、表示しているブラウザから読む。
 * 読めない行は帯を空にして「—」（docs/lgd/data-feeds.md）。表示部品だけの状態は `MeterView` のストーリー。
 */
const meta = {
  title: 'Widgets/MeterWidget',
  component: MeterWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 1, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 1, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('meter', (d, a) => {
      d.g.gs.veil = !!a.veil;
      d.setCfg('meter', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { MeterWidget }, template: '<MeterWidget id="meter" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×1' };
export const Big: Story = { name: '横長 3×1', args: { w: 3, h: 1 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
