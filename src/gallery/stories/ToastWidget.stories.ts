import type { Meta, StoryObj } from '@storybook/vue3-vite';
import ToastWidget from '../../widgets/toast/ToastWidget.vue';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; pos: '上' | '下'; dur: number; veil: boolean; edit: boolean };

/**
 * トースト通知（`toast`）。標準 2×1。お知らせ・完了・警告の3つの発火ボタン。出すのは共通のトーストで、表示位置・表示秒数の設定は
 * 共通のトーストの仕組みが読む（このストーリーの中ではトーストの重なりは出ない。画面全体は DashboardRoot で確かめる）。
 */
const meta = {
  title: 'Widgets/ToastWidget',
  component: ToastWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 1, pos: '上', dur: 3, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    pos: { control: 'inline-radio', options: ['上', '下'], description: '設定「表示位置」' },
    dur: { control: { type: 'range', min: 2, max: 8, step: 1 }, description: '設定「表示秒数」' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('toast', (d, a) => {
      d.setCfg('toast', 'pos', a.pos === '下' ? '下' : '上');
      d.setCfg('toast', 'dur', Number(a.dur) || 3);
      d.g.gs.veil = !!a.veil;
      d.setCfg('toast', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { ToastWidget }, template: '<ToastWidget id="toast" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×1' };
export const Big: Story = { name: '2×2', args: { h: 2 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
