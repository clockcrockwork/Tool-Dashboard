import type { Meta, StoryObj } from '@storybook/vue3-vite';
import ChatWidget from '../../widgets/chat/ChatWidget.vue';
import { chatDraft } from '../../widgets/chat/status';
import { AI_STATES, applyAi, applyChat, type AiState, type ChatSample } from '../ai-samples';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; ai: AiState; chat: ChatSample; text: string; bar: boolean; veil: boolean; edit: boolean };

/**
 * AIチャット（`chat`）。標準 2×3。AIの帯（翻訳と共有）＋会話（新しいものが下）＋入力欄と送信／停止＋定型ボタン＋新しい会話＋前面表示。
 * **ローカルAIの実行部分は P4**: この版（P2）には入っていないので、帯は最初から「この版ではローカルAIを使えません」、送った発言は残り、
 * 応答は出ない（`noengine`）。会話・生成中・「準備ができしだい答えます」は実行部分がある場合の**見本の状態**（応答は見本の文で、AIの答えではない）。会話は「会話を保存」がオンのときだけ保存し、
 * 生成途中の応答は保存しない。人前では隠すの既定はオン。
 */
const meta = {
  title: 'Widgets/ChatWidget',
  component: ChatWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 3, ai: 'noengine', chat: 'empty', text: '', bar: true, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 2, max: 3, step: 1 }, description: '縦のマス数' },
    ai: { control: 'select', options: AI_STATES, description: 'AIの状態（noengine はこの版の本当の状態。ほかは実行部分がある場合の見本で、ダウンロード・生成はしない）' },
    chat: { control: 'inline-radio', options: ['empty', 'talk', 'gen', 'wait', 'noengine'], description: '会話（見本）' },
    text: { control: 'text', description: '入力中の文字（保存しない）' },
    bar: { description: '設定「定型ボタンを表示」' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す（既定オン）' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('chat', (d, a) => {
      applyAi(d, a.ai as AiState);
      applyChat(d, 'chat', a.chat as ChatSample);
      chatDraft.set(d, 'chat', String(a.text));
      d.setCfg('chat', 'bar', !!a.bar);
      d.g.gs.veil = !!a.veil;
      d.setCfg('chat', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { ChatWidget }, template: '<ChatWidget id="chat" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: 'この版（P2）: 実行部分が無い 2×3（初期・例の依頼）' };
export const Idle: Story = { name: '未ダウンロード（実行部分がある場合の見本）', args: { ai: 'idle' } };
export const Talk: Story = { name: '会話（見本の応答）', args: { ai: 'ready', chat: 'talk' } };
export const Gen: Story = { name: '生成中（見本。送信が停止に）', args: { chat: 'gen' } };
export const Wait: Story = { name: '準備ができしだい答えます（ダウンロード中の見本）', args: { ai: 'dl', chat: 'wait' } };
export const NoEngine: Story = { name: 'この版（P2）: 送っても応答は出ない', args: { chat: 'noengine' } };
export const Typing: Story = { name: '入力中（2行）', args: { text: '次の文章を要約して：\n本文' } };
export const NoBar: Story = { name: '定型ボタンなし', args: { bar: false } };
export const Small: Story = { name: '2×2', args: { h: 2, ai: 'ready', chat: 'talk' } };
export const Err: Story = { name: '読み込み失敗（見本）', args: { ai: 'err' } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true, ai: 'ready', chat: 'talk' } };
