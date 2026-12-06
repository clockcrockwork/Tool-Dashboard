import type { Meta, StoryObj } from '@storybook/vue3-vite';
import ConvertWidget from '../../widgets/convert/ConvertWidget.vue';
import type { CvCat } from '../../widgets/convert/convert';
import { setCv } from '../../widgets/convert/status';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; cat: CvCat; input: string; rev: boolean; veil: boolean; edit: boolean };

/**
 * 単位換算（`convert`）。標準 2×2。種類（長さ・重さ・温度・データ）＋入力＋入れ替え＋答え（有効数字6桁）。
 * 種類・入力・入れ替えは保存しない。
 */
const meta = {
  title: 'Widgets/ConvertWidget',
  component: ConvertWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 2, cat: 'len', input: '10', rev: false, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 2, max: 3, step: 1 }, description: '縦のマス数' },
    cat: { control: 'inline-radio', options: ['len', 'wt', 'temp', 'data'], description: '種類' },
    input: { control: 'text', description: '入力値' },
    rev: { description: '単位を入れ替えた' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('convert', (d, a) => {
      setCv(d, 'convert', { cat: (a.cat as CvCat | undefined) ?? 'len', input: typeof a.input === 'string' ? a.input : '', rev: !!a.rev });
      d.g.gs.veil = !!a.veil;
      d.setCfg('convert', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { ConvertWidget }, template: '<ConvertWidget id="convert" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×2（10 km）' };
export const Temp: Story = { name: '温度・入れ替え', args: { cat: 'temp', input: '98.6', rev: true } };
export const Empty: Story = { name: '数でない入力', args: { input: '' } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
