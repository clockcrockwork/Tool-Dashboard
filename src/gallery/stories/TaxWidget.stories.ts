import type { Meta, StoryObj } from '@storybook/vue3-vite';
import TaxWidget from '../../widgets/tax/TaxWidget.vue';
import type { TaxData, TaxDir } from '../../widgets/tax/data';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; v: string; dir: TaxDir; rate: number; rates: string; round: '切り捨て' | '四捨五入' | '切り上げ'; veil: boolean; edit: boolean };

/**
 * 税込・税抜（`tax`）。標準 2×2。計算の向き＋金額＋税込・税抜・消費税の3行（入力していない側が大きい）。
 * 下の帯で税率の切替（設定のカンマ区切り、4つまで）とコピー。設定「1円未満」の丸め方。最後の入力は記録（区画 `w:tax`）。
 */
const meta = {
  title: 'Widgets/TaxWidget',
  component: TaxWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 2, v: '1980', dir: 'in', rate: 0, rates: '10, 8', round: '切り捨て', veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 2, max: 3, step: 1 }, description: '縦のマス数' },
    v: { control: 'text', description: '金額' },
    dir: { control: 'inline-radio', options: ['in', 'ex'], description: '計算の向き（in: 税込 → 税抜、ex: 税抜 → 税込）' },
    rate: { control: { type: 'range', min: 0, max: 3, step: 1 }, description: '選んだ税率（帯の何番目か）' },
    rates: { control: 'text', description: '設定「税率（%、カンマ区切り）」' },
    round: { control: 'inline-radio', options: ['切り捨て', '四捨五入', '切り上げ'], description: '設定「1円未満」' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('tax', (d, a) => {
      d.setData<TaxData>('tax', { v: typeof a.v === 'string' ? a.v : '', dir: a.dir === 'ex' ? 'ex' : 'in', rate: Number(a.rate) || 0 });
      d.setCfg('tax', 'rates', typeof a.rates === 'string' ? a.rates : '10, 8');
      d.setCfg('tax', 'round', typeof a.round === 'string' ? a.round : '切り捨て');
      d.g.gs.veil = !!a.veil;
      d.setCfg('tax', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { TaxWidget }, template: '<TaxWidget id="tax" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×2（税込 → 税抜）' };
export const Ex: Story = { name: '税抜 → 税込・8%', args: { dir: 'ex', rate: 1 } };
export const FourRates: Story = { name: '税率4つ', args: { rates: '10, 8, 5, 0' } };
export const Empty: Story = { name: '金額が空', args: { v: '' } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
