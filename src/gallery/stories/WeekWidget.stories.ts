import type { Meta, StoryObj } from '@storybook/vue3-vite';
import WeekWidget from '../../widgets/week/WeekWidget.vue';
import { widgetLgd } from '../storybook';
import { AGENDA_ID, initialAgenda, type AgendaData, type AgendaEvent } from '../../widgets/agenda/data';
import { FIXED_NOW } from '../dash';

/** 月曜から 1・2・3・4・5・0・1 件（4件以上は点が3つ）. */
function manyEvents(): AgendaData {
  const t = new Date(FIXED_NOW);
  const mon = new Date(t.getFullYear(), t.getMonth(), t.getDate() - ((t.getDay() + 6) % 7));
  const events: AgendaEvent[] = [];
  [1, 2, 3, 4, 5, 0, 1].forEach((n, i) => {
    for (let k = 0; k < n; k++) events.push({ id: events.length + 1, ts: new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i, 9 + k).getTime(), hasTime: true, n: '予定' + String(k + 1), c: 'a1' });
  });
  return { events };
}

type Args = { w: number; h: number; start: '月' | '日'; events: '既定' | 'なし' | '多い'; veil: boolean; edit: boolean };

/**
 * 週間カレンダー（`week`）。標準 4×1。今日を含む7日、今日の印、日本の祝日（`--hol` と下線、読み上げで祝日名）。
 * 点はその日の予定の件数（予定の記録から数える。0件は点なし、1〜3件は件数、4件以上は3つ）。予定を人前では隠している間は点を出さない。
 */
const meta = {
  title: 'Widgets/WeekWidget',
  component: WeekWidget,
  tags: ['autodocs'],
  args: { w: 4, h: 1, start: '月', events: '既定', veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 3, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    start: { control: 'inline-radio', options: ['月', '日'], description: '設定「週の始まり」' },
    events: { control: 'inline-radio', options: ['既定', 'なし', '多い'], description: '予定の記録（既定はプロトタイプの初期値、多いは 1〜5件の日）' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('week', (d, a) => {
      d.setCfg('week', 'start', a.start === '日' ? '日' : '月');
      d.setData<AgendaData>(AGENDA_ID, a.events === 'なし' ? { events: [] } : a.events === '多い' ? manyEvents() : initialAgenda(FIXED_NOW));
      d.g.gs.veil = !!a.veil;
      d.setCfg('week', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { WeekWidget }, template: '<WeekWidget id="week" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 4×1' };
export const Small: Story = { name: '小型 3×1', args: { w: 3 } };
export const Sunday: Story = { name: '日曜はじまり', args: { start: '日' } };
export const NoEvents: Story = { name: '予定なし（点なし）', args: { events: 'なし' } };
export const ManyEvents: Story = { name: '予定が多い週（4件以上は点3つ）', args: { events: '多い' } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
