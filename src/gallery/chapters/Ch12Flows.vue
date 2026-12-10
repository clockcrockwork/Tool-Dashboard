<script setup lang="ts">
/**
 * 12章 空・処理中・失敗・復旧。部品シート #flows と同じ並びで、ウィジェットごとの状態の流れを左から並べる。
 * 天気（5状態、`setWeatherState`）、TODO の空、日の出・日の入りの許可（`setSunAsk`）、スクリプト・画像変換・受け渡し（P2d-2、
 * 見本の状態を `src/gallery/tool-samples.ts` から入れる。コードの実行・変換・送受信はしない）と翻訳（P2e、見本の状態を
 * `src/gallery/ai-samples.ts` から入れる。ダウンロード・生成はしない）は本物のウィジェット。`real` の無い段は原本（Parts.dc.html）の
 * 見本のマークアップをそのまま描く（クラスだけ、src/gallery/proto.ts。今はすべて本物）。
 */
import { onMounted, ref } from 'vue';
import { setWeatherState, type WxState } from '../../widgets/weather';
import { setSunAsk } from '../../widgets/sun/status';
import { scriptsRec, selectScript, showRun } from '../../widgets/script/status';
import { showItems } from '../../widgets/imgconv/status';
import { shareRec } from '../../widgets/share/status';
import { IMG_ROWS, SCRIPT_OF, SCRIPT_STATES, SHARE_LISTS, type ImgState, type ScriptState, type ShareState } from '../tool-samples';
import { flowSnap } from '../proto';
import { applyTranslate, type AiState } from '../ai-samples';
import type { DashSetup } from '../dash';
import GalleryControls from '../parts/GalleryControls.vue';
import KindTag from '../parts/KindTag.vue';
import WidgetSnap from '../parts/WidgetSnap.vue';
import type { PatternKind } from '../parts/kinds';

/** 段の種類（`.kd` の色）: e 空・l 処理中・o 通常・x 失敗・f 復旧。 */
type Kd = 'e' | 'l' | 'o' | 'x' | 'f';
const KD: Record<Kd, string> = { e: '空', l: '処理中', o: '通常', x: '失敗', f: '復旧' };
type Real = Readonly<{ id: string; cols: number; rows: number; prepare: DashSetup }>;
type Fig = Readonly<{ kd: Kd; kdl?: string; b: string; w: number; h: number; p?: string; arrow?: string; real?: Real }>;
type Flow = Readonly<{ n: number; title: string; fl: string; kind: PatternKind; figs: readonly Fig[] }>;

const wx = (st: WxState): Real => ({ id: 'weather', cols: 2, rows: 1, prepare: d => { setWeatherState(d, st); } });
/** 日の出・日の入り: 場所が「現在地」で許可のお願い（`ask`）・断られた（`no`）、都市を選んで復旧（東京）. */
const sun = (st: 'ask' | 'no' | null): Real => ({ id: 'sun', cols: 2, rows: 1, prepare: (d) => {
  d.setCfg('sun', 'loc', st ? '現在地' : '東京');
  setSunAsk(d, 'sun', st);
} });
const todoEmpty: Real = { id: 'todo', cols: 2, rows: 2, prepare: d => { d.data.todo = { items: [] }; } };
/** スクリプト 3×3: 見本の実行状態（実行はしない）. */
const script = (st: ScriptState): Real => ({ id: 'script', cols: 3, rows: 3, prepare: (d) => {
  scriptsRec.ensure(d, 'script');
  selectScript(d, 'script', SCRIPT_OF[st] || 'sc1');
  showRun(d, 'script', SCRIPT_STATES[st]);
} });
/** 画像変換 2×2: 見本の行（変換はしない）. */
const img = (st: ImgState): Real => ({ id: 'imgconv', cols: 2, rows: 2, prepare: (d) => { showItems(d, 'imgconv', IMG_ROWS[st]); } });
/** 受け渡し 2×3: 見本の一覧（送受信はしない）. */
/** 翻訳 2×2: 見本の AI の状態と訳文（ダウンロード・生成はしない）. */
const tr = (st: AiState): Real => ({ id: 'translate', cols: 2, rows: 2, prepare: (d) => { applyTranslate(d, 'translate', st); } });
const share = (st: ShareState): Real => ({ id: 'share', cols: 2, rows: 3, prepare: (d) => { shareRec.set(d, 'share', { items: SHARE_LISTS[st] }); } });

const FLOWS: readonly Flow[] = [
  { n: 0, title: '天気', fl: '通信するウィジェット（天気、GitHub、RSS）は同じ形。ガラスの面に重ねて状態を出す。', kind: 'vue', figs: [
    { kd: 'e', b: '未接続', w: 346, h: 153, p: '「接続する」から始める。', arrow: '接続する', real: wx('empty') },
    { kd: 'l', b: '読み込み', w: 346, h: 153, p: '形だけ先に出す（スケルトン）。', arrow: '届いた', real: wx('load') },
    { kd: 'o', b: '通常', w: 346, h: 153, arrow: '次の更新', real: wx('ok') },
    { kd: 'l', b: '更新中', w: 346, h: 153, p: '前の値を薄く残し、右上で回す。', arrow: '通信できない', real: wx('stale') },
    { kd: 'x', b: '失敗', w: 346, h: 153, p: '「もう一度」と最終更新の時刻。押すと読み込みへ戻る。', real: wx('err') },
  ] },
  { n: 1, title: '翻訳（ローカルAI）', fl: 'AIの準備は上の細い帯で知らせる。翻訳とチャットで共通。状態は2つの軸: 実行部分（この版に入っているか・GPU で動かせるか）とモデル（未ダウンロードから使えるまで）。この版（P2）には実行部分が無く、帯は最初から左端の「この版ではローカルAIを使えません」。未ダウンロードから先は実行部分がある場合の見本（ダウンロード・生成はしない）', kind: 'vue', figs: [
    { kd: 'x', kdl: '使えない', b: 'この版（P2）', w: 346, h: 320, p: '実行部分が入っていない。ダウンロードを勧めない（ボタンなし）。', real: tr('noengine') },
    { kd: 'e', b: '未ダウンロード', w: 346, h: 320, p: '容量と「準備する」。', arrow: '準備する', real: tr('idle') },
    { kd: 'l', b: 'ダウンロード中', w: 346, h: 320, p: '進み具合の線と、止めるボタン。', arrow: '保存できた', real: tr('dl') },
    { kd: 'l', b: '読み込み中', w: 346, h: 320, p: '回る印と「AIを読み込み中…」。', arrow: '使える', real: tr('load') },
    { kd: 'o', b: '通常', w: 346, h: 320, p: '帯が消える。（見本の訳文）', arrow: 'メモリ不足など', real: tr('ready') },
    { kd: 'x', b: '失敗', w: 346, h: 320, p: '理由と「もう一度」。', real: tr('err') },
  ] },
  { n: 2, title: 'スクリプト', fl: '結果の欄と下の状態の行で知らせる。エラーは行に印を付ける。', kind: 'vue', figs: [
    { kd: 'e', b: '待機', w: 526, h: 486, p: '結果の欄に、何が出るかを書く。', arrow: '▶ 実行', real: script('idle') },
    { kd: 'l', b: '実行中', w: 526, h: 486, p: '止めるボタンと経過時間。ログは届いた順に出す。', arrow: '終わった', real: script('run') },
    { kd: 'o', b: '完了', w: 526, h: 486, p: '戻り値と型、かかった時間。（見本の結果。P2 は実行環境が無く「準備中」になる）', arrow: '例外が出たとき', real: script('done') },
    { kd: 'x', b: 'エラー', w: 526, h: 486, p: '行の印と「4行目へ」。直して再実行で復旧。', arrow: '入力が取れないとき', real: script('fail') },
    { kd: 'x', b: '入力なし', w: 526, h: 486, p: '理由と「手入力にする」を結果の欄に出す。', real: script('noin') },
  ] },
  { n: 3, title: '画像変換', fl: 'ドロップの面が、追加すると一覧に変わる。', kind: 'vue', figs: [
    { kd: 'e', b: '空', w: 346, h: 320, p: '「画像をドロップ」（「見本で試す」はプロトタイプ専用で、開発用のビルドだけ）。', arrow: '画像を追加', real: img('empty') },
    { kd: 'l', b: '変換中', w: 346, h: 320, p: '全体と1枚ずつの進み具合。', arrow: '終わった', real: img('busy') },
    { kd: 'o', b: '完了', w: 346, h: 320, p: '減った量と保存ボタン。', arrow: '読めない形式', real: img('done') },
    { kd: 'x', b: '失敗', w: 346, h: 320, p: '理由と「選び直す」。大きすぎるときは長辺を下げて、書き出せない形式はJPEGでやり直せる。', real: img('err') },
  ] },
  { n: 4, title: 'TODO と 受け渡し', fl: '中身が無いときは、何をすれば増えるかを1行で。', kind: 'vue', figs: [
    { kd: 'e', b: 'TODO 空', w: 346, h: 320, p: '「上の欄に書いて Enter で追加します」。', real: todoEmpty },
    { kd: 'e', b: '受け渡し 空', w: 346, h: 486, p: '送り方の案内。', arrow: '送る', real: share('empty') },
    { kd: 'l', b: '送信待ち', w: 346, h: 486, p: '相手の確認を待つ（P4）。P2 は送らずに「未送信」で残す。', arrow: '受け取った', real: share('unsent') },
    { kd: 'o', b: '未読あり', w: 346, h: 486, p: '新しい行を強調し、一覧ボタンに件数。', real: share('unread') },
  ] },
  { n: 5, title: '日の出・日の入り（許可）', fl: '許可が要る機能は、ブラウザに聞く前にウィジェットの中で説明する。', kind: 'vue', figs: [
    { kd: 'l', kdl: 'お願い', b: 'お願い', w: 346, h: 153, p: '理由と「位置を使う」「都市を選ぶ」。', arrow: '断られた', real: sun('ask') },
    { kd: 'x', b: '断られた', w: 346, h: 153, p: '直し方と、もう一度・都市を選ぶ。', arrow: '都市を選んだ', real: sun('no') },
    { kd: 'f', b: '復旧', w: 346, h: 153, p: '選んだ都市で表示。', real: sun(null) },
  ] },
];

/**
 * 原本のマークアップでは textarea と select の中身が value 属性で書かれている（プロトタイプの実行環境が値を入れる）。
 * HTML としてはそのままでは映らないので、描いたあとに value 属性を値として入れる。
 */
const root = ref<HTMLElement | null>(null);
onMounted(() => {
  root.value?.querySelectorAll<HTMLTextAreaElement | HTMLSelectElement>('.snapi :is(textarea, select)[value]').forEach((el) => {
    el.value = el.getAttribute('value') ?? '';
  });
});
</script>

<template>
  <section id="flows" ref="root" class="ch"><h2>12. 空・処理中・失敗・復旧</h2>
    <p class="lead2">ウィジェットごとに、状態がどう移るかを左から順に並べました。矢印の上は、次の状態に移るきっかけです。</p>
    <GalleryControls small />
    <div class="kleg"><span class="kd k-e">空</span>まだ何も無い<span class="kd k-l">処理中</span>待っている・お願いしている<span class="kd k-o">通常</span><span class="kd k-x">失敗</span>うまくいかなかった<span class="kd k-f">復旧</span>失敗から戻った</div>
    <div v-for="f in FLOWS" :key="f.n" class="flow">
      <h3 class="h3">{{ f.title }} <KindTag :kind="f.kind" /></h3>
      <p class="fl">{{ f.fl }}</p>
      <div class="stage one fstage">
        <template v-for="(g, i) in f.figs" :key="i">
          <figure class="fr">
            <figcaption><span class="kd" :class="'k-' + g.kd">{{ g.kdl ?? KD[g.kd] }}</span><b>{{ g.b }}</b></figcaption>
            <WidgetSnap v-if="g.real" :id="g.real.id" :cols="g.real.cols" :rows="g.real.rows" :w="g.w" :h="g.h" :label="f.title + '：' + g.b" :prepare="g.real.prepare" />
            <!-- 原本の見本のマークアップ（信頼できる固定の文字列）をそのまま描く -->
            <!-- eslint-disable-next-line vue/no-v-html -->
            <div v-else class="snapf" role="img" :aria-label="f.title + '：' + g.b" :style="{ width: g.w + 'px', height: g.h + 'px' }"><div class="snapi" inert v-html="flowSnap(f.n, i)" /></div>
            <p v-if="g.p">{{ g.p }}</p>
          </figure>
          <div v-if="g.arrow" class="arr" aria-hidden="true"><span>{{ g.arrow }}</span><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 18px; height: 18px"><path d="M5 12h13M13 7l5 5-5 5" /></svg></div>
        </template>
      </div>
    </div>
  </section>
</template>
