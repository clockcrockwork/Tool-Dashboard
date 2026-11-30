import type { Meta, StoryObj } from '@storybook/vue3-vite';
import TranslateWidget from '../../widgets/translate/TranslateWidget.vue';
import { setInput } from '../../widgets/translate/status';
import { AI_STATES, applyTranslate, type AiState } from '../ai-samples';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; ai: AiState; input: string; bar: boolean; veil: boolean; edit: boolean };

/**
 * 翻訳（`translate`）。標準 2×2。AIの帯（翻訳と AIチャットで共有）＋言語の組と入れ替え＋入力と訳文（幅520px以上で左右）＋入力補助の帯＋
 * 前面表示。**ローカルAIの実行部分は P4**: この版（P2）には入っていないので、帯は最初から「この版ではローカルAIを使えません」（`noengine`。
 * 「翻訳」は「この版にはローカルAIの実行部分が入っていないため使えません…」と知らせて何もしない）。ほかの状態はモデルの軸の**見本**で、
 * 実行部分があるものとして描く（ダウンロードも生成もしない）。入力と訳文は保存しない。人前では隠すの既定はオン。
 */
const meta = {
  title: 'Widgets/TranslateWidget',
  component: TranslateWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 2, ai: 'noengine', input: '明日の会議は15時からに変更になりました。資料は午前中に共有します。', bar: true, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 2, max: 3, step: 1 }, description: '縦のマス数' },
    ai: { control: 'select', options: AI_STATES, description: 'AIの状態（noengine はこの版の本当の状態。ほかは実行部分がある場合の見本で、ダウンロード・生成はしない）' },
    input: { control: 'text', description: '入力（保存しない）' },
    bar: { description: '設定「補助ボタンを表示」' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す（既定オン）' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('translate', (d, a) => {
      applyTranslate(d, 'translate', a.ai as AiState);
      setInput(d, 'translate', String(a.input));
      d.setCfg('translate', 'bar', !!a.bar);
      d.g.gs.veil = !!a.veil;
      d.setCfg('translate', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { TranslateWidget }, template: '<TranslateWidget id="translate" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: 'この版（P2）: 実行部分が無い 2×2（初期）' };
export const Idle: Story = { name: '未ダウンロード（実行部分がある場合の見本）', args: { ai: 'idle' } };
export const Wide: Story = { name: '4×2（入力と訳文が左右）', args: { w: 4 } };
export const Small: Story = { name: '補助ボタンなし', args: { bar: false } };
export const Stopped: Story = { name: '停止中・保存済み（見本）', args: { ai: 'stopped' } };
export const Download: Story = { name: 'ダウンロード中（見本）', args: { ai: 'dl' } };
export const Load: Story = { name: '読み込み中（見本）', args: { ai: 'load' } };
export const Done: Story = { name: '訳文（見本の訳文）', args: { ai: 'ready' } };
export const Gen: Story = { name: '生成中（見本）', args: { ai: 'gen' } };
export const Err: Story = { name: '読み込み失敗（見本）', args: { ai: 'err' } };
export const NoGpu: Story = { name: 'GPU で動かせない（実行部分がある場合の見本）', args: { ai: 'nogpu' } };
export const Empty: Story = { name: '入力なし', args: { input: '' } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
