import type { Meta, StoryObj } from '@storybook/vue3-vite';
import CountdownWidget from '../../widgets/countdown/CountdownWidget.vue';
import { COUNTDOWN_ASK } from '../../widgets/countdown/countdown';
import { setNotifyAsk } from '../../app/runtime/notify';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; label: string; date: string; ask: 'none' | 'ask' | 'no'; veil: boolean; edit: boolean };

/**
 * カウントダウン（`countdown`）。標準 2×1。残り日数の大きな数字と名前。設定は「名前」「日付」「当日に通知」。
 * 当日と過ぎた日は 0、読めない日付は「–」。時刻は 2026-11-19 に固定（年末まで 42日）。
 * 当日の知らせ（利用者の決定 2026-11-29）は部品ではなく Dashboard の実行管理（runner.ts）が出す（未配置でも。開いている間だけ）。
 * 設定パネルで日付を変えた・「当日に通知」をオンにしたとき、通知の許否がまだなら共通の枠の許可のお願い（`ask`）。
 * 断られたら「通知を出せません」（`no`）。どちらでも画面の中のトーストでは知らせる。
 */
const meta = {
  title: 'Widgets/CountdownWidget',
  component: CountdownWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 1, label: '年末まで', date: '2026-12-31', ask: 'none', veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 1, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    label: { description: '設定「名前」' },
    date: { description: '設定「日付」（YYYY-MM-DD）' },
    ask: { control: 'inline-radio', options: ['none', 'ask', 'no'], description: '許可のお願い（共通の通知が共通の枠の cover に出す）' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('countdown', (d, a) => {
      d.setCfg('countdown', 'label', String(a.label));
      d.setCfg('countdown', 'date', String(a.date));
      setNotifyAsk(d, 'countdown', a.ask === 'none' ? null : a.ask === 'no' ? 'no' : 'ask', COUNTDOWN_ASK);
      d.g.gs.veil = !!a.veil;
      d.setCfg('countdown', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { CountdownWidget }, template: '<CountdownWidget id="countdown" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×1' };
export const Small: Story = { name: '小型 1×1', args: { w: 1 } };
export const Today: Story = { name: '当日（0日）', args: { label: '締め切り', date: '2026-11-19' } };
export const Ask: Story = { name: '許可のお願い', args: { ask: 'ask' } };
export const Denied: Story = { name: '通知を出せません', args: { ask: 'no' } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
