import type { Meta, StoryObj } from '@storybook/vue3-vite';
import ImgconvWidget from '../../widgets/imgconv/ImgconvWidget.vue';
import type { ImgFmt } from '../../widgets/imgconv/imgconv';
import { IMG_ROWS as ROWS, type ImgState as State } from '../tool-samples';
import { showItems } from '../../widgets/imgconv/status';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; state: State; fmt: ImgFmt; veil: boolean; edit: boolean };

/**
 * 画像変換（`imgconv`）。標準 2×2。ドロップ受け＋集計と全体の進み具合＋ファイル行の一覧（縦2以上）＋左に設定（横3以上×縦2以上）。
 * 端末の中だけで変換する（createImageBitmap → canvas → toBlob）。一覧と画像は保存しない。失敗した行には理由ごとの次の操作
 * （選び直す・長辺を下げる・JPEGでもう一度）。ここの行は見本（変換しない。保存すると「見本なので保存できません」）。
 * 「見本で試す」はプロトタイプ専用で、開発用のビルドだけに出る。
 */
const meta = {
  title: 'Widgets/ImgconvWidget',
  component: ImgconvWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 2, state: 'empty', fmt: 'WebP', veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数（3以上×縦2以上で左に設定）' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数（2以上で一覧）' },
    state: { control: 'inline-radio', options: ['empty', 'busy', 'done', 'err'], description: '一覧（見本）' },
    fmt: { control: 'inline-radio', options: ['WebP', 'JPEG', 'PNG', 'AVIF'], description: '設定「形式」' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('imgconv', (d, a) => {
      showItems(d, 'imgconv', ROWS[a.state as State]);
      d.setCfg('imgconv', 'fmt', String(a.fmt));
      d.g.gs.veil = !!a.veil;
      d.setCfg('imgconv', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { ImgconvWidget }, template: '<ImgconvWidget id="imgconv" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '空 2×2' };
export const Busy: Story = { name: '変換中', args: { state: 'busy' } };
export const Done: Story = { name: '完了', args: { state: 'done' } };
export const Failed: Story = { name: '失敗（読めない形式・AVIF で書き出せない）', args: { state: 'err', fmt: 'AVIF' } };
export const Side: Story = { name: '4×2（左に設定、PNG は品質なし）', args: { w: 4, h: 2, state: 'done', fmt: 'PNG' } };
export const Small: Story = { name: '小型 2×1（集計だけ）', args: { h: 1, state: 'err' } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true, state: 'done' } };
