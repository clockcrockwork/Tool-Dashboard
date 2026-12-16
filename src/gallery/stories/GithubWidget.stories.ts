import type { Meta, StoryObj } from '@storybook/vue3-vite';
import GithubWidget from '../../widgets/github/GithubWidget.vue';
import { setGithubState } from '../../widgets/github/status';
import type { SourceState } from '../../widgets/shared/source';
import { widgetLgd } from '../storybook';
import { setPullsAdapter } from '../../widgets/github/adapter';
import { GithubError, type Pr } from '../../widgets/github/github';

type Args = { w: number; h: number; st: SourceState; veil: boolean; edit: boolean; fd: '見本' | 'GitHub'; repo: string };

/** P4c: GitHub を選んだときの表示（取得先は差し替え。外へは出ない）。リポジトリ `demo/none` は「見つかりません」. */
const PULLS: Pr[] = [
  { n: 128, t: '天気の取得を表示中だけにする', st: 'Review' },
  { n: 127, t: 'トークンを端末にだけ保存する', st: 'Draft' },
  { n: 125, t: 'Dependabot の定期更新', st: 'Merged' },
  { n: 124, t: '直書きの style をクラスへ', st: 'Open' },
  { n: 121, t: '書き出しの確認の文面', st: 'Merged' },
  { n: 119, t: '横向きの切り欠き', st: 'Open' },
];
setPullsAdapter({ fetch: (url) => (url.includes('/repos/demo/none/') ? Promise.reject(new GithubError('notfound')) : Promise.resolve(PULLS)) });

/**
 * GitHub PR（`github`、部品シート 9章）。標準 3×2、最小 2×2。見本のデータ（未接続の点つき）。状態アイコン付きの行
 * （Open・Review・Draft・Merged）。外部情報の5状態: 通常・読み込み・更新中・空・失敗。
 * 設定「データ」が GitHub（P4c）なら、そのリポジトリの PR（未接続の点は出ない。縦1マスに2行）。ここでは取得先を差し替える。
 */
const meta = {
  title: 'Widgets/GithubWidget',
  component: GithubWidget,
  tags: ['autodocs'],
  args: { w: 3, h: 2, st: 'ok', veil: false, edit: false, fd: '見本', repo: '' },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 2, max: 3, step: 1 }, description: '縦のマス数' },
    st: { control: 'select', options: ['ok', 'load', 'stale', 'empty', 'err'], description: '状態（表示テスト用）' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す' },
    edit: { description: '編集モード' },
    fd: { control: 'inline-radio', options: ['見本', 'GitHub'], description: '設定「データ」（P4c）' },
    repo: { control: 'text', description: '設定「リポジトリ（owner/repo）」' },
  },
  parameters: {
    lgd: widgetLgd('github', (d, a) => {
      d.setCfg('github', 'fd', String(a.fd));
      d.setCfg('github', 'repo', String(a.repo));
      setGithubState(d, a.st as SourceState);
      d.g.gs.veil = !!a.veil;
      d.setCfg('github', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { GithubWidget }, template: '<GithubWidget id="github" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 3×2' };
export const Small: Story = { name: '小型 2×2', args: { w: 2 } };
export const Loading: Story = { name: '読み込み', args: { st: 'load' } };
export const Stale: Story = { name: '更新中', args: { st: 'stale' } };
export const Empty: Story = { name: '空（未接続）', args: { st: 'empty' } };
export const Failed: Story = { name: '失敗', args: { st: 'err' } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
export const Live: Story = { name: 'GitHub 3×3（取得した PR）', args: { h: 3, fd: 'GitHub', repo: 'demo/app' } };
export const NoRepo: Story = { name: 'GitHub・リポジトリ未入力', args: { fd: 'GitHub', repo: '' } };
export const NotFound: Story = { name: 'GitHub・見つからない', args: { fd: 'GitHub', repo: 'demo/none' } };
