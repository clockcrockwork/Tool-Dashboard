import type { Meta, StoryObj } from '@storybook/vue3-vite';
import DialogLayer from '../../app/shell/overlays/DialogLayer.vue';
import ToastStack from '../../app/shell/ToastStack.vue';
import { useDash } from '../../app/context';
import { DIALOG_SAMPLES } from '../../app/store/overlays';
import type { LgdParams } from '../storybook';
import { TRUST_ASK_MSG, codeFacts, visibleCode } from '../../widgets/script/status';

type Args = { kind: 'alert' | 'confirm' };

/**
 * 確認と警告のダイアログ `.dlg`（仕様書 3章・5章、部品シート 6章「ダイアログ」）。取り消せない操作の確認と、必ず読んでほしいお知らせだけ。
 * それ以外はトーストか帯にする。開いたら、取り消せない確認は「キャンセル」、お知らせは「閉じる」にフォーカス。
 * Esc と暗幕でキャンセル。閉じたら開いたボタンへフォーカスを戻す。`<dialog>` を `showModal()` で開くので、背後は操作できずフォーカスも中に留まる。ブラウザの戻るもキャンセル扱い。開いた状態の見本（描くときにもう開いている）はモーダルにせずその場に描く。
 * 見本は表示テストと同じ文（`DIALOG_SAMPLES`）。押すと閉じる（「試す」で開き直せる）。
 */
const meta = {
  title: 'Shell/DialogLayer',
  component: DialogLayer,
  tags: ['autodocs'],
  args: { kind: 'confirm' },
  argTypes: { kind: { control: 'inline-radio', options: ['alert', 'confirm'], description: 'お知らせ（1つ）か確認（2つ）' } },
  parameters: {
    lgd: {
      layout: 'bar',
      height: 300,
      setup: (d, a) => { d.ui.dlg = a.kind === 'alert' ? DIALOG_SAMPLES.alert() : DIALOG_SAMPLES.confirm(d); },
    } satisfies LgdParams,
  },
  render: () => ({ components: { DialogLayer }, template: '<DialogLayer />' }),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<Args>;

/** 取り消せない操作の確認（キャンセル・削除する）。 */
export const Confirm: Story = { name: '確認' };
/** お知らせ（閉じる だけ）。 */
export const Alert: Story = { name: 'お知らせ', args: { kind: 'alert' } };
/** 中身を添えた確認（P4e: 確かめていないスクリプトを実行する前に、コードをそのまま見せる。長い行は折り返し、多い行は箱の中でスクロール。下に行数・文字数・入力）。 */
export const WithCode: Story = {
  name: '中身つきの確認（スクリプト）',
  parameters: {
    lgd: {
      layout: 'bar',
      height: 460,
      setup: (d) => {
        const sc = {
          src: 'clip' as const,
          code: '// 受け取ったコード\nconst words = input.split(/\\s+/);\nconsole.log(\'語の数\', words.length);\nreturn words.map((w) => w[0].toUpperCase() + w.slice(1)).join(\' \');\n',
        };
        d.ui.dlg = { title: '「外から」を実行しますか', msg: TRUST_ASK_MSG, two: true, okLabel: '実行する', code: visibleCode(sc.code), codeNote: codeFacts(sc) };
      },
    } satisfies LgdParams,
  },
};

/** ボタンから開く。フォーカスの移り方と、閉じたあとに開いたボタンへ戻ることを確かめる。 */
export const Try: Story = {
  name: '試す（開いて閉じる）',
  parameters: { lgd: { layout: 'bar', height: 320, timers: true, setup: d => { d.ui.dlg = null; } } satisfies LgdParams },
  render: () => ({
    components: { DialogLayer, ToastStack },
    setup: () => {
      const d = useDash();
      return { alert: () => { d.confirm(DIALOG_SAMPLES.alert()); }, confirm: () => { d.confirm(DIALOG_SAMPLES.confirm(d)); } };
    },
    template: '<div style="display:flex;gap:8px;padding:8px"><button class="chip" @click="alert">お知らせを開く</button><button class="chip" @click="confirm">確認を開く</button></div><DialogLayer /><ToastStack />',
  }),
};
