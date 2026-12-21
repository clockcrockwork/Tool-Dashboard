import type { Meta, StoryObj } from '@storybook/vue3-vite';
import ScriptWidget from '../../widgets/script/ScriptWidget.vue';
import { setPermAsk, SCRIPT_CLIP_ASK } from '../../app/runtime/permission';
import { scriptsRec, selectScript, showRun } from '../../widgets/script/status';
import { initialScripts } from '../../widgets/script/script';
import { SCRIPT_OF, SCRIPT_STATES as STATES, type ScriptState as State } from '../tool-samples';
import { widgetLgd } from '../storybook';

type Args = { w: number; h: number; script: string; state: State; ask: boolean; big: boolean; veil: boolean; edit: boolean };

/**
 * スクリプト（`script`）。標準 3×3、置かずに使うときは 5×4。切替チップ・コード欄（JavaScript の色分け）・入力の取り方（手入力・選んだ文字・
 * クリップボード）・出力（ログ・結果・エラー）・実行・強制停止・再実行・Alt+1〜9（仕様書 12章）。**このページの中ではコードを実行しない**
 * （アプリの ▶ は別の realm の `sandbox.ts` で実行する。P4e。ここでは実行しない）。記録は非同期の記録の保存先、実行の結果は保存しない。
 * 人前では隠すの既定はオン。クリップボードを読む許可のお願いは共通の仕組み（`ask`）。
 */
const meta = {
  title: 'Widgets/ScriptWidget',
  component: ScriptWidget,
  tags: ['autodocs'],
  args: { w: 3, h: 3, script: 'sc1', state: 'idle', ask: false, big: false, veil: false, edit: false },
  argTypes: {
    w: { control: { type: 'range', min: 2, max: 4, step: 1 }, description: '横のマス数' },
    h: { control: { type: 'range', min: 1, max: 3, step: 1 }, description: '縦のマス数' },
    script: { control: 'select', options: initialScripts().items.map(x => x.id), description: '選んでいるスクリプト（状態が待機のとき）' },
    state: { control: 'select', options: Object.keys(STATES), description: '実行の状態（見本）' },
    ask: { description: 'クリップボードの許可のお願い（共通の許可のお願い）' },
    big: { description: '大きく表示（左にコード、右に入力と出力）' },
    veil: { description: '「中身を隠す」がオンで、このウィジェットを人前では隠す（既定オン）' },
    edit: { description: '編集モード' },
  },
  parameters: {
    lgd: widgetLgd('script', (d, a) => {
      const st = a.state as State;
      scriptsRec.ensure(d, 'script');
      selectScript(d, 'script', SCRIPT_OF[st] || String(a.script));
      showRun(d, 'script', STATES[st]);
      setPermAsk(d, 'script', 'clipboard', a.ask ? 'ask' : null, { copy: SCRIPT_CLIP_ASK });
      d.ui.big = a.big ? 'script' : null;
      d.g.gs.veil = !!a.veil;
      d.setCfg('script', 'veil', !!a.veil);
    }),
  },
  render: () => ({ components: { ScriptWidget }, template: '<ScriptWidget id="script" />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

export const Normal: Story = { name: '通常 3×3（待機）' };
export const Running: Story = { name: '実行中', args: { state: 'run' } };
export const Done: Story = { name: '完了（見本の結果）', args: { state: 'done' } };
export const Failed: Story = { name: 'エラー（4行目）', args: { state: 'fail' } };
export const Stopped: Story = { name: '強制停止', args: { state: 'cancel' } };
export const NoInput: Story = { name: '入力を取得できない', args: { state: 'noin' } };
export const Pending: Story = { name: '実行環境が無いとき（準備中）', args: { state: 'pending' } };
export const Small: Story = { name: '小型 2×2（コード欄なし）', args: { w: 2, h: 2, state: 'done' } };
export const Ask: Story = { name: 'クリップボードの許可のお願い', args: { script: 'sc2', ask: true } };
export const Veil: Story = { name: '人前では隠す', args: { veil: true } };
