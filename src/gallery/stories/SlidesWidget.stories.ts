import type { Meta, StoryObj } from '@storybook/vue3-vite';
import SlidesWidget from '../../widgets/slides/SlidesWidget.vue';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; auto: boolean; sec: number; veil: boolean; edit: boolean };

/**
 * スライドショー（`slides`）。標準 2×2。止まる位置のある横送りの4枚＋前後のボタン＋現在位置の印。自動再生（設定）は表示中だけ、
 * 間隔（2〜10秒）ごとに送る。右下のボタンで自動再生を止める・再生する（設定 `auto` を切り替える）。今のスライドは保存しない。
 * 端末が動きを減らす設定（`prefers-reduced-motion: reduce`）のときは自動で送らず、右下のボタンは再生の印。押したらこのセッションの間だけ
 * 送る（横送りの滑らかな動きはしない）。
 */
const meta = {
  title: 'Widgets/SlidesWidget',
  component: SlidesWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 2, auto: false, sec: 4, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    auto: { description: '設定「自動再生」' },
    sec: { control: { type: 'range', min: 2, max: 10, step: 1 }, description: '設定「間隔」（秒）' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('slides', (d, a) => {
      d.setCfg('slides', 'auto', !!a.auto);
      d.setCfg('slides', 'sec', Number(a.sec) || 4);
      d.g.gs.veil = !!a.veil;
      d.setCfg('slides', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { SlidesWidget }, template: '<SlidesWidget id="slides" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×2（自動再生オフ）' };
export const Auto: Story = { name: '自動再生（2秒）', args: { auto: true, sec: 2 } };
export const Small: Story = { name: '小型 2×1', args: { h: 1 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
