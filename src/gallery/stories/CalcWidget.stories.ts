import type { Meta, StoryObj } from '@storybook/vue3-vite';
import CalcWidget from '../../widgets/calc/CalcWidget.vue';
import { CALC_INIT, calcKeys, type CalcKey } from '../../widgets/calc/calc';
import { setCalc } from '../../widgets/calc/status';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; keys: string; veil: boolean; edit: boolean };

/**
 * 電卓（`calc`）。標準 2×3。上に表示（10桁に丸め、11文字を超えたら指数表記）、下に4列のキー。式と表示は保存しない。
 * 「押したキー」に並べたキーを順に押した状態で描く（例 `1280÷3=` → 426.6666667）。
 */
const meta = {
  title: 'Widgets/CalcWidget',
  component: CalcWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 3, keys: '', veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 2, max: 3, step: 1 }, description: '縦のマス数' },
    keys: { control: 'text', description: '押したキー（C ± % ÷ × − + = . と数字）' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('calc', (d, a) => {
      setCalc(d, 'calc', calcKeys([...(typeof a.keys === 'string' ? a.keys : '')] as CalcKey[], CALC_INIT));
      d.g.gs.veil = !!a.veil;
      d.setCfg('calc', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { CalcWidget }, template: '<CalcWidget id="calc" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×3' };
export const Result: Story = { name: '1280 ÷ 3 =', args: { keys: '1280÷3=' } };
export const Long: Story = { name: '指数表記', args: { keys: '123456789×987654321=' } };
export const Small: Story = { name: '小型 2×2', args: { h: 2 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
