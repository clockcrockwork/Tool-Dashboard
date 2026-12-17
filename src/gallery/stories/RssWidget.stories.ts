import type { Meta, StoryObj } from '@storybook/vue3-vite';
import RssWidget from '../../widgets/rss/RssWidget.vue';
import { setRssFeed, setRssState } from '../../widgets/rss/status';
import type { SourceState } from '../../widgets/shared/source';
import { widgetLgd } from '../storybook';
import { setFeedsAdapter, RelayError, type LiveFeed } from '../../widgets/rss/adapter';
import type { RssData } from '../../widgets/rss/data';

type Args = { w: number; h: number; feed: number; st: SourceState; veil: boolean; edit: boolean; fd: '見本' | '中継'; relay: string };

/**
 * P4d: 中継を選んだときの表示（中継は差し替え。外へは出ない）。中継の URL に `deny` を含むと「このページを許していません」、
 * フィード `https://broken.example/` は「フィードではありませんでした」.
 */
const NOW = Date.now();
const ITEMS: Record<string, string[]> = {
  'https://blog.example.com/feed': ['View Transitions を使った画面の切り替え', 'CSS anchor positioning でメニューを置く', 'Popover API の使いどころ', 'Web Locks でタブを1つに', 'Service Worker の更新の流れ'],
  'https://news.example.org/atom.xml': ['今週のブラウザの更新', 'Cloudflare Workers の新しい制限', 'Vue 3 の小さな改善'],
};
setFeedsAdapter({
  fetch: (relay, subs) => (relay.includes('deny') ? Promise.reject(new RelayError('origin')) : Promise.resolve(subs.map((s): LiveFeed => ({
    name: s.name, url: s.url,
    items: (ITEMS[s.url] ?? []).map((t, i) => ({ t, at: NOW - (i * 5 + 1) * 3_600_000, u: s.url + '#' + String(i) })),
    fail: s.url === 'https://broken.example/' ? 'notfeed' : null,
  })))),
});
const SUBS: RssData['subs'] = [
  { id: 1, name: 'ブログ', url: 'https://blog.example.com/feed' },
  { id: 2, name: '', url: 'https://news.example.org/atom.xml' },
  { id: 3, name: '壊れた', url: 'https://broken.example/' },
];

/**
 * RSS（`rss`、部品シート 9章）。標準 3×3、最小 2×2。見本のデータ（未接続の点つき）。切替でフィードを選び、選んだ中を縦に送る。
 * 選んでいるフィードは記録に名前で保存する（利用者の決定 U4）。外部情報の5状態: 通常・読み込み・更新中・空・失敗。
 * 設定「データ」が中継（P4d）なら、中継を通して取ったフィード（未接続の点は出ない。行を押すと記事を開く）。中継の URL が空なら
 * 「接続する」。ここでは中継を差し替える。
 */
const meta = {
  title: 'Widgets/RssWidget',
  component: RssWidget,
  tags: ['autodocs'],
  args: { w: 3, h: 3, feed: 0, st: 'ok', veil: false, edit: false, fd: '見本', relay: '' },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 2, max: 3, step: 1 }, description: '縦のマス数' },
    feed: { control: 'inline-radio', options: [0, 1, 2], description: '選んでいるフィード（Dev / Design / Tools）' },
    st: { control: 'select', options: ['ok', 'load', 'stale', 'empty', 'err'], description: '状態（表示テスト用）' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
    fd: { control: 'inline-radio', options: ['見本', '中継'], description: '設定「データ」（P4d）' },
    relay: { control: 'text', description: '設定「中継の URL」（`deny` を含むと許していない）' },
  },
  parameters: {
    lgd: widgetLgd('rss', (d, a) => {
      d.setData<RssData>('rss', { feed: '', subs: SUBS });
      d.setCfg('rss', 'fd', String(a.fd));
      d.setCfg('rss', 'relay', String(a.relay));
      setRssFeed(d, 'rss', Number(a.feed));
      setRssState(d, a.st as SourceState);
      d.g.gs.veil = !!a.veil;
      d.setCfg('rss', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { RssWidget }, template: '<RssWidget id="rss" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 3×3（Dev）' };
export const Design: Story = { name: 'Design を選んだ', args: { feed: 1 } };
export const Small: Story = { name: '小型 2×2', args: { w: 2, h: 2 } };
export const Loading: Story = { name: '読み込み', args: { st: 'load' } };
export const Stale: Story = { name: '更新中', args: { st: 'stale' } };
export const Empty: Story = { name: '空（未接続）', args: { st: 'empty' } };
export const Failed: Story = { name: '失敗', args: { st: 'err' } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
export const Relay: Story = { name: '中継 3×3（取得したフィード）', args: { fd: '中継', relay: 'https://lgd-relay.example.workers.dev' } };
export const RelayNone: Story = { name: '中継の URL が空（接続する）', args: { fd: '中継' } };
export const RelayDenied: Story = { name: '中継がこのページを許していない', args: { fd: '中継', relay: 'https://deny.example.workers.dev' } };
