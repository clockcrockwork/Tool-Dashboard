import type { Meta, StoryObj } from '@storybook/vue3-vite';
import ShareWidget from '../../widgets/share/ShareWidget.vue';
import { setPermAsk } from '../../app/runtime/permission';
import { draft, setTo, shareRec } from '../../widgets/share/status';
import { SHARE_LISTS as LIST, type ShareState as State } from '../tool-samples';
import { widgetLgd } from '../storybook';
import { showTestPeers } from '../../widgets/share/net/test-peers';

type Args = { w: number; h: number; state: State; to: string; text: string; ask: boolean; veil: boolean; edit: boolean };

/**
 * 受け渡し（`share`）。標準 2×3。送り先の選択（接続の点）＋入力・画像・送る＋送受信の一覧（未読の塗り、受け取りの確認のカード）＋
 * 貼り付け・つながっている台数（「端末をつなぐ」を開く）・前面表示。ストーリーでは何も送らない（`PENDING_TRANSPORT`）: 送っても一覧に
 * 「未送信」で残し、送れたとは言わない（`unsent`）。人前では隠すの既定はオン。貼り付けの許可のお願いは共通の仕組み（`ask`）。
 * 送り先はペアリングした端末の見本（iPhone は接続中・仕事用PC はオフライン。`testPeerViews`）。本物の送受信は P4g（`net/`）。
 */
const meta = {
  title: 'Widgets/ShareWidget',
  component: ShareWidget,
  tags: ['autodocs'],
  args: { w: 2, h: 3, state: 'sample', to: 'all', text: '', ask: false, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 2, max: 3, step: 1 }, description: '縦のマス数' },
    state: { control: 'inline-radio', options: ['sample', 'empty', 'unread', 'request', 'unsent'], description: '一覧（見本）' },
    to: { control: 'inline-radio', options: ['all', 'd1', 'd2'], description: '送り先' },
    text: { control: 'text', description: '入力中の文字' },
    ask: { description: 'クリップボードの許可のお願い（貼り付け）' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す（既定オン）' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('share', (d, a) => {
      showTestPeers(d);
      shareRec.set(d, 'share', { items: LIST[a.state as State] });
      setTo(d, 'share', String(a.to));
      draft.set(d, 'share', String(a.text));
      setPermAsk(d, 'share', 'clipboard', a.ask ? 'ask' : null);
      d.g.gs.veil = !!a.veil;
      d.setCfg('share', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { ShareWidget }, template: '<ShareWidget id="share" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 2×3（見本の2行）' };
export const Empty: Story = { name: '空', args: { state: 'empty' } };
export const Unread: Story = { name: '未読あり', args: { state: 'unread' } };
export const Request: Story = { name: '受け取りの確認', args: { state: 'request' } };
export const Unsent: Story = { name: '送れなかった（未送信の行）', args: { state: 'unsent' } };
export const Typing: Story = { name: '入力中・送り先 iPhone', args: { to: 'd1', text: '駅の北口で待ってます\n10分遅れます' } };
export const Ask: Story = { name: 'クリップボードの許可のお願い', args: { ask: true } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
