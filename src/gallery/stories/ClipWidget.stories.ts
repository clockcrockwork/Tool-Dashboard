import type { Meta, StoryObj } from '@storybook/vue3-vite';
import ClipWidget from '../../widgets/clip/ClipWidget.vue';
import { initialClips, type ClipData } from '../../widgets/clip/data';
import { setClipAsk } from '../../widgets/clip/status';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; empty: boolean; ask: 'none' | 'ask' | 'no'; veil: boolean; edit: boolean };

/**
 * クリップボード履歴（`clip`）。標準 2×2。タップでコピーする行（コピーできたことを確かめてから「コピーしました」）と「別の端末へ送る」
 * （受け渡しが入るまで「受け渡しは準備中です」）、「今の内容を保存」（最大20件）。読むときの許可のお願いは共通の仕組み（`ask`・`no`）。
 * 人前では隠すの既定はオン。
 */
const meta = {
  title: 'Widgets/ClipWidget',
  component: ClipWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 2, empty: false, ask: 'none', veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 2, max: 3, step: 1 }, description: '縦のマス数' },
    empty: { description: '保存した行が無い' },
    ask: { control: 'inline-radio', options: ['none', 'ask', 'no'], description: 'クリップボードの許可のお願い（共通の許可のお願い）' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す（既定オン）' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('clip', (d, a) => {
      d.setData<ClipData>('clip', a.empty ? { items: [] } : initialClips());
      setClipAsk(d, 'clip', a.ask === 'none' ? null : a.ask === 'no' ? 'no' : 'ask');
      d.g.gs.veil = !!a.veil;
      d.setCfg('clip', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { ClipWidget }, template: '<ClipWidget id="clip" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×2' };
export const Empty: Story = { name: '空', args: { empty: true } };
export const Ask: Story = { name: 'クリップボードの許可のお願い', args: { ask: 'ask' } };
export const Denied: Story = { name: 'クリップボードを読めません', args: { ask: 'no' } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
