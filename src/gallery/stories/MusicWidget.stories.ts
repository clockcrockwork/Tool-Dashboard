import type { Meta, StoryObj } from '@storybook/vue3-vite';
import MusicWidget from '../../widgets/music/MusicWidget.vue';
import { MUSIC_IDLE } from '../../widgets/music/music';
import { setMusic } from '../../widgets/music/status';
import { FIXED_NOW } from '../dash';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; playing: boolean; veil: boolean; edit: boolean };

/**
 * ミュージック（`music`）。標準 2×2。音を出さない見本（「Track 01 / Artist」、3:34）。再生は継続実行で、外しても・閉じても再生中が続く
 * （実行中の一覧に入る）。位置は始めた時刻から計算し、描き直しは表示中だけ。再生中かどうか・位置は保存しない。
 */
const meta = {
  title: 'Widgets/MusicWidget',
  component: MusicWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 2, playing: false, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    playing: { description: '再生中（1:12 から）' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('music', (d, a) => {
      setMusic(d, 'music', a.playing ? { on: true, pos: MUSIC_IDLE.pos, at: FIXED_NOW } : MUSIC_IDLE);
      d.g.gs.veil = !!a.veil;
      d.setCfg('music', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { MusicWidget }, template: '<MusicWidget id="music" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×2（止まっている）' };
export const Playing: Story = { name: '再生中', args: { playing: true } };
export const Small: Story = { name: '小型 2×1', args: { h: 1 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
