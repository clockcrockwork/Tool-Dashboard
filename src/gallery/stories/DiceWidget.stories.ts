import type { Meta, StoryObj } from '@storybook/vue3-vite';
import DiceWidget from '../../widgets/dice/DiceWidget.vue';
import { setDice } from '../../widgets/dice/status';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; sides: '6' | '10' | '20'; face: number; veil: boolean; edit: boolean };

/**
 * サイコロ（`dice`）。標準 1×1。面全体がボタンで、押すと振る（crypto.getRandomValues）。面の数は設定（6・10・20）。出目は保存しない
 * （再読み込みで 4 に戻る）。
 */
const meta = {
  title: 'Widgets/DiceWidget',
  component: DiceWidget,
  tags: ['autodocs'],
  args: { w: 1, h: 1, sides: '6', face: 4, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 1, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    sides: { control: 'inline-radio', options: ['6', '10', '20'], description: '設定「面の数」' },
    face: { control: { type: 'range', min: 1, max: 20, step: 1 }, description: '出目（面の数より大きいときは面の数）' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('dice', (d, a) => {
      d.setCfg('dice', 'sides', String(a.sides));
      setDice(d, 'dice', Number(a.face) || 4);
      d.g.gs.veil = !!a.veil;
      d.setCfg('dice', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { DiceWidget }, template: '<DiceWidget id="dice" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 1×1（d6）' };
export const D20: Story = { name: '20面（d20）', args: { sides: '20', face: 17 } };
export const Wide: Story = { name: '2×1', args: { w: 2 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
