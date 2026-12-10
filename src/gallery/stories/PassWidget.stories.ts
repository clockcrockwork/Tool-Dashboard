import type { Meta, StoryObj } from '@storybook/vue3-vite';
import PassWidget from '../../widgets/pass/PassWidget.vue';
import { pwRegen } from '../../widgets/pass/status';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; len: number; num: boolean; sym: boolean; veil: boolean; edit: boolean };

/**
 * パスワード生成（`pass`）。標準 2×2。文字列＋長さのスライダー（8〜32）＋数字・記号＋再生成・コピー。
 * 乱数は crypto.getRandomValues だけ（偏りは引き直しで無くす）。文字列は開くたびに変わり、保存も書き出しもしない。
 */
const meta = {
  title: 'Widgets/PassWidget',
  component: PassWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 2, len: 16, num: true, sym: false, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 2, max: 3, step: 1 }, description: '縦のマス数' },
    len: { control: { type: 'range', min: 8, max: 32, step: 1 }, description: '長さ' },
    num: { description: '数字' },
    sym: { description: '記号' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('pass', (d, a) => {
      pwRegen(d, 'pass', { len: Number(a.len) || 16, num: !!a.num, sym: !!a.sym });
      d.g.gs.veil = !!a.veil;
      d.setCfg('pass', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { PassWidget }, template: '<PassWidget id="pass" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×2' };
export const Long: Story = { name: '32文字・記号あり', args: { len: 32, sym: true } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
