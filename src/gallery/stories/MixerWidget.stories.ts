import type { Meta, StoryObj } from '@storybook/vue3-vite';
import MixerWidget from '../../widgets/mixer/MixerWidget.vue';
import type { MixerData, MixLevels } from '../../widgets/mixer/data';
import { setMixRun } from '../../widgets/mixer/status';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; on: boolean; rain: number; wave: number; wind: number; noise: number; veil: boolean; edit: boolean };

/**
 * 環境音ミキサー（`mixer`）。標準 2×2。雨・波・風・ノイズの縦の太いスライダーと再生・停止のボタン。音はその場で合成した簡易なノイズ
 * （Web Audio）で、継続実行: 外しても・閉じても・人前では隠しても鳴り続け、止めるのはボタン（と配置が消えたときの後始末）だけ。
 * 音量は保存し、鳴っているかは保存しない。`on` は表示だけ（音は出さない。ボタンを押すと本当に鳴る）。
 */
const meta = {
  title: 'Widgets/MixerWidget',
  component: MixerWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 2, on: false, rain: 60, wave: 35, wind: 0, noise: 0, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    on: { description: '鳴っている（表示だけ）' },
    rain: { control: { type: 'range', min: 0, max: 100, step: 1 }, description: '雨の音量' },
    wave: { control: { type: 'range', min: 0, max: 100, step: 1 }, description: '波の音量' },
    wind: { control: { type: 'range', min: 0, max: 100, step: 1 }, description: '風の音量' },
    noise: { control: { type: 'range', min: 0, max: 100, step: 1 }, description: 'ノイズの音量' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('mixer', (d, a) => {
      const levels = [a.rain, a.wave, a.wind, a.noise].map(x => Number(x) || 0) as unknown as MixLevels;
      d.setData<MixerData>('mixer', { levels });
      setMixRun(d, 'mixer', { on: !!a.on });
      d.g.gs.veil = !!a.veil;
      d.setCfg('mixer', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { MixerWidget }, template: '<MixerWidget id="mixer" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×2（止まっている）' };
export const Playing: Story = { name: '鳴っている', args: { on: true } };
export const Small: Story = { name: '小型 2×1', args: { h: 1 } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
