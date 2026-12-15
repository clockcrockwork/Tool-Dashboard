import type { Meta, StoryObj } from '@storybook/vue3-vite';
import BarView from '../../widgets/shared/BarView.vue';
import ChartNote from '../../widgets/shared/ChartNote.vue';
import DonutView from '../../widgets/shared/DonutView.vue';
import HeatView from '../../widgets/shared/HeatView.vue';
import LineView from '../../widgets/shared/LineView.vue';
import PieView from '../../widgets/shared/PieView.vue';
import { lineHead } from '../../widgets/shared/charts';
import { parseManual, toGrid, toParts } from '../../widgets/shared/series';

/**
 * グラフの表示部品（P4a、docs/lgd/p4.md）。取り先を知らず、値の形（点の並び・項目・濃さ・済み/全部）だけを受け取る。
 * ウィジェットの外（ほかのウィジェットの行・表の中）でも同じ見せ方で使える。ここでは手入力の値で描く。
 */
const pts = parseManual('1月 12, 2月 18, 3月 9, 4月 22, 5月 17, 6月 25').points;
const many = parseManual(Array.from({ length: 40 }, (_, i) => String((i * 37) % 23)).join(', ')).points;
const box = (inner: string, cls = 'in u-col u-g10', gap = ''): string =>
  '<div class="w" style="width: 340px; height: 200px; position: relative"><div class="' + cls + '" style="padding: 16px 18px; height: 100%' + gap + '">' + inner + '</div></div>';

const meta = {
  title: 'Parts/ChartViews',
  component: BarView,
  tags: ['autodocs'],
  args: { title: '売上', unit: '万円', points: pts, on: pts.length - 1 },
  render: (args) => ({ components: { BarView }, setup: () => ({ args }), template: box('<BarView v-bind="args" />') }),
} satisfies Meta<typeof BarView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Bar: Story = { name: '棒（6点、最後が強い色）' };
export const BarDense: Story = { name: '棒（40点。間を詰めてラベルを省く）', args: { points: many, on: many.length - 1 } };
export const Line: Story = {
  name: '折れ線（数は最後の値、増減は1つ前との比）',
  render: () => ({ components: { LineView }, setup: () => ({ h: lineHead(pts), v: pts.map(p => p.v) }), template: box('<LineView title="売上" :value="h.value" :delta="h.delta" :values="v" />', 'in u-col u-g6') }),
};
export const Pie: Story = {
  name: '円（4つ以上は大きい2つと「その他」）',
  render: () => ({ components: { PieView }, setup: () => ({ items: toParts(pts).items }), template: box('<PieView :items="items" />', 'in u-ac u-jc u-flex', '; gap: 18px') }),
};
export const Heat: Story = {
  name: 'ヒートマップ（最大値を3とした4段）',
  render: () => ({ components: { HeatView }, setup: () => ({ levels: toGrid(many).levels }), template: box('<HeatView :levels="levels" label="40個の値の大きさ" />', 'in u-ac u-je u-clip u-flex') }),
};
export const Donut: Story = {
  name: 'ドーナツ（済み/全部）',
  render: () => ({ components: { DonutView }, setup: () => ({}), template: box('<DonutView :done="3" :total="8" />', 'in u-ac u-jc u-flex') }),
};
export const Empty: Story = {
  name: '値が無い・読めない（見本で埋めない）',
  render: () => ({ components: { ChartNote }, setup: () => ({}), template: box('<ChartNote state="ok" :empty="true" /><ChartNote state="err" note="値を読めません（2つ目）" :empty="false" />') }),
};
