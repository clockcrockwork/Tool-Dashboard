import type { Meta, StoryObj } from '@storybook/vue3-vite';
import MeterView from '../../widgets/shared/MeterView.vue';
import type { MeterRow } from '../../widgets/shared/meter';

/**
 * メーターの表示部品（`MeterView`）。取り先を知らず、行ごとの読み取りの結果だけを受け取る（docs/lgd/data-feeds.md 3章）。
 * メーター以外のウィジェットも、取り先（フィード）を変えてこの見せ方を使える。ここでは4つの状態を並べる。
 */
const ICON = 'M8 8h8v8H8zM10 4.5V8M14 4.5V8M10 16v3.5M14 16v3.5M4.5 10H8M4.5 14H8M16 10h3.5M16 14h3.5';
const rows: MeterRow[] = [
  { key: 'ok', label: '値がある', icon: ICON, reading: { state: 'ok', value: { pct: 62 }, note: '例' } },
  { key: 'load', label: '読み込み中', icon: ICON, reading: { state: 'load' } },
  { key: 'none', label: '読めない', icon: ICON, color: 'var(--c2)', reading: { state: 'none', note: 'この環境に API が無い' } },
  { key: 'err', label: '失敗', icon: ICON, reading: { state: 'err' } },
];

const meta = {
  title: 'Parts/MeterView',
  component: MeterView,
  tags: ['autodocs'],
  args: { rows },
  render: (args) => ({
    components: { MeterView },
    setup: () => ({ args }),
    template: '<div class="w" style="width: 340px; height: 200px; position: relative"><MeterView v-bind="args" /></div>',
  }),
} satisfies Meta<typeof MeterView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const States: Story = { name: '4つの状態（値・読み込み中・読めない・失敗）' };
