<script setup lang="ts">
/**
 * 翻訳 (translate) — 2×2, vd. AIの帯＋言語の組と入れ替え＋入力と訳文（幅520px以上で左右）＋入力補助の帯＋前面表示（仕様書 8章）.
 * Prototype: Main.dc.html section data-w="translate" (markup 1316–1352); `ai`, `trGo`, `trSwap`, `trKey`, `trFocus`, `trPaste`… in `renderVals()`.
 *
 * ローカルAIの実エンジンは P4（`localai/engine.ts`）。この版（P2）には実行部分が無く、帯は最初から「この版ではローカルAIを使えません」。何もダウンロードせず、訳文も出ない。
 * 入力した文章と訳文は保存しない（`status.ts`）。言語の組だけを記録に持つ（`data.ts`）。人前では隠すの既定はオン（登録の `priv`）。
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { choosePlacement } from '../../app/shell/sheets/selectMenu';
import { MEMO_ID } from '../memo/append';
import { collapse } from '../../app/store/overlays';
import { BIG_D, SMALL_D, isBig } from '../shared/front';
import { aiOf, aiRefresh, bandAct, bandOf } from '../localai/status';
import type { TranslateData } from './data';
import { LANGS, LANGS_FROM } from './translate';
import { setInput, setPair, trClear, trCopy, trGenerating, trGo, trInput, trPaste, trRun, trRunOf, trSend, trSwap, trToMemo } from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);

/** Whether the chosen model is stored here (a read of the engine's storage; nothing is downloaded or prepared). */
void aiRefresh(d);
const band = computed(() => bandOf(d));
const pair = computed(() => w.data<TranslateData>());
const input = computed(() => trInput.get(d, w.id));
const run = computed(() => trRunOf(d, w.id));
const out = computed(() => run.value.out);
const gen = computed(() => trGenerating(d, w.id));
/** 生成は同時に1つだけ: ほかの配置（AIチャット）が生成している間は押せない（仕様書 8章）. */
const other = computed(() => { const g = aiOf(d).gen; return !!g && g !== w.id; });
const big = computed(() => isBig(d, w.id));
const bar = computed(() => !!w.cfg('bar') || big.value);

function onKey(e: KeyboardEvent): void {
  e.stopPropagation();
  if (e.key === 'Escape') { collapse(d); return; }
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); trRun(d, w.id); }
}
/** スマホで入力時に前面表示（仕様書 6章、設定「スマホで入力時に前面表示」）. */
function onFocus(): void {
  if (!d.ui.big && w.cfg('expand') && d.env.width < 720) Object.assign(d.ui, { big: w.id, panel: 'none' });
}
function toggleBig(): void {
  if (d.ui.big === w.id) {
    collapse(d);
    try { (document.activeElement as HTMLElement | null)?.blur?.(); } catch { /* noop */ }
  } else Object.assign(d.ui, { big: w.id, panel: 'none', edit: false, sel: null });
}
</script>

<template>
  <WidgetFrame>
    <div class="in" style="flex-direction: column; gap: 8px; padding: 12px 14px 8px">
      <div class="ais" :class="band.cls" role="status">
        <span v-if="band.spin" class="sp" aria-hidden="true" />
        <span v-if="band.bar" class="aip" aria-hidden="true"><div :style="{ scale: band.pct + ' 1' }" /></span>
        <span class="tx">{{ band.text }}</span>
        <button v-if="band.act" class="chip" :class="band.btnCls" @click="bandAct(d)">{{ band.btn }}</button>
      </div>
      <div class="lrow">
        <select class="inp lsel" aria-label="翻訳元の言語" :value="pair.from" @change="setPair(d, w.id, { from: ($event.target as HTMLSelectElement).value })">
          <option v-for="v in LANGS_FROM" :key="v" :value="v">{{ v }}</option>
        </select>
        <button class="nb" aria-label="言語を入れ替える" @click="trSwap(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" /></svg></button>
        <select class="inp lsel" aria-label="翻訳先の言語" :value="pair.to" @change="setPair(d, w.id, { to: ($event.target as HTMLSelectElement).value })">
          <option v-for="v in LANGS" :key="v" :value="v">{{ v }}</option>
        </select>
      </div>
      <div class="trb">
        <div class="trin"><textarea aria-label="翻訳する文章" placeholder="翻訳する文章" :value="input" @input="setInput(d, w.id, ($event.target as HTMLTextAreaElement).value)" @keydown="onKey" @focus="onFocus" /></div>
        <div class="trout scr" aria-live="polite"><span v-if="!out" class="mut">ここに訳文が出ます</span><span :class="gen ? 'typing' : ''">{{ out }}</span></div>
      </div>
      <div class="ab show">
        <template v-if="bar">
          <button class="abb" aria-label="貼り付け" @pointerdown.prevent @click="trPaste(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M9 4h6v3H9zM7 5.5H5v15h14v-15h-2" /></svg></button>
          <button class="abb" aria-label="入力を消す" @pointerdown.prevent @click="trClear(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg></button>
          <button class="abb" aria-label="訳文をコピー" @click="trCopy(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M9 9h10v10H9zM5 15V5h10" /></svg></button>
          <button class="abb" aria-label="訳文を別の端末へ送る" @click="trSend(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" /></svg></button>
          <button class="abb" aria-label="訳文をメモに送る" @click="e => choosePlacement(d, MEMO_ID, '送るメモ', e, to => { trToMemo(d, w.id, to); })"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M5 19l1-4L16.5 4.5l3 3L9 18z" /></svg></button>
        </template>
        <span class="abs" />
        <button class="abb" :aria-label="big ? '元の大きさに戻す' : '大きく表示'" @click="toggleBig"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path :d="big ? SMALL_D : BIG_D" /></svg></button>
        <button class="chip" :class="gen ? '' : 'pri'" :disabled="other" style="min-height: 40px; padding: 0 16px; font-size: var(--fs-m); flex: none" @click="trGo(d, w.id)">{{ gen ? '止める' : '翻訳' }}</button>
      </div>
    </div>
  </WidgetFrame>
</template>
