import type { Meta, StoryObj } from '@storybook/vue3-vite';
import SplitWidget from '../../widgets/split/SplitWidget.vue';
import type { SplitData, SplitUnit } from '../../widgets/split/data';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; total: string; n: number; unit: SplitUnit; mode: '多めに集める' | '幹事が払う'; veil: boolean; edit: boolean };

/**
 * 割り勘（`split`）。標準 2×2。合計金額＋人数のステッパー（1〜99、押し続けると連続、PageUp/PageDown で10人）＋1人あたり＋端数の説明。
 * 下の帯で端数の単位（1・10・100・1000円）とコピー（クリップボードが書けてから「結果をコピーしました」）。設定「端数の扱い」。
 * 最後の入力は記録（区画 `w:split`）。
 */
const meta = {
  title: 'Widgets/SplitWidget',
  component: SplitWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 2, total: '12800', n: 4, unit: 100, mode: '多めに集める', veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 2, max: 3, step: 1 }, description: '縦のマス数' },
    total: { control: 'text', description: '合計金額' },
    n: { control: { type: 'range', min: 1, max: 99, step: 1 }, description: '人数' },
    unit: { control: 'inline-radio', options: [1, 10, 100, 1000], description: '端数の単位' },
    mode: { control: 'inline-radio', options: ['多めに集める', '幹事が払う'], description: '設定「端数の扱い」' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('split', (d, a) => {
      d.setData<SplitData>('split', { total: typeof a.total === 'string' ? a.total : '', n: Number(a.n) || 1, unit: (Number(a.unit) || 100) as SplitUnit });
      d.setCfg('split', 'mode', a.mode === '幹事が払う' ? '幹事が払う' : '多めに集める');
      d.g.gs.veil = !!a.veil;
      d.setCfg('split', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { SplitWidget }, template: '<SplitWidget id="split" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×2（ちょうど）' };
export const Over: Story = { name: '多めに集める（3人）', args: { n: 3 } };
export const Host: Story = { name: '幹事が払う（3人）', args: { n: 3, mode: '幹事が払う' } };
export const Empty: Story = { name: '合計金額が空', args: { total: '' } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
