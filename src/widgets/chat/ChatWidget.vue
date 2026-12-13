<script setup lang="ts">
/**
 * AIチャット (chat) — 2×3, vd. AIの帯＋会話（新しいものが下）＋入力欄と送信／停止＋定型ボタン＋新しい会話＋前面表示（仕様書 8章）.
 * Prototype: Main.dc.html section data-w="chat" (markup 1354–1388); `ai`, `msgs`, `chatSugg`, `chatKey`, `chatTools`, `chatNew`… in `renderVals()`.
 *
 * ローカルAIの実エンジンは P4（`localai/engine.ts`）。この版（P2）には実行部分が無く、帯は最初から「この版ではローカルAIを使えません」。何もダウンロードせず、応答も出ない（見本の応答を流さない）。
 * 会話は非同期の記録の保存先、「会話を保存」がオフなら空で保存、生成途中の応答は保存しない（`status.ts`）。人前では隠すの既定はオン。
 */
import { computed, watch } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { choosePlacement } from '../../app/shell/sheets/selectMenu';
import { MEMO_ID } from '../memo/append';
import { collapse } from '../../app/store/overlays';
import { BIG_D, SMALL_D, isBig } from '../shared/front';
import { aiOf, aiRefresh, bandAct, bandOf } from '../localai/status';
import { CHAT_SUGG, CHAT_TOOLS, applyTool, inputHeight, lastAnswer } from './chat';
import {
  chatAgain, chatAsk, chatCopy, chatDraft, chatGenerating, chatNew, chatRunOf, chatSend, chatSendAway, chatStop, chatToMemo, ensureChat, keepChanged, keepOf,
} from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const slot = ensureChat(d, w.id);

/** Whether the chosen model is stored here (a read of the engine's storage; nothing is downloaded or prepared). */
void aiRefresh(d);
const band = computed(() => bandOf(d));
const run = computed(() => chatRunOf(d, w.id));
const input = computed(() => chatDraft.get(d, w.id));
const gen = computed(() => chatGenerating(d, w.id));
const busy = computed(() => aiOf(d).gen !== null);
const big = computed(() => isBig(d, w.id));
const bar = computed(() => !!w.cfg('bar') || big.value);
const noSend = computed(() => !input.value.trim() || busy.value);

type View = { key: string; mine: boolean; t: string; typing: string; wait: boolean; acts: boolean; mid: number };
const msgs = computed<View[]>(() => {
  const list = slot.loading ? [] : slot.value.msgs;
  const last = lastAnswer(list);
  const out: View[] = list.map((m, i) => ({ key: 'm' + String(m.id), mine: m.r === 'u', t: m.t, typing: '', wait: false, acts: m.r === 'a' && i === last && !busy.value && run.value.phase !== 'run', mid: m.id }));
  const r = run.value;
  if (r.phase === 'run') out.push({ key: 'live', mine: false, t: r.live, typing: r.live ? 'typing' : '', wait: !r.live, acts: false, mid: 0 });
  return out.reverse();
});
const empty = computed(() => msgs.value.length === 0);

watch(() => keepOf(d, w.id), () => { keepChanged(d, w.id); });

function onInput(e: Event): void {
  chatDraft.set(d, w.id, (e.target as HTMLTextAreaElement).value);
}
function onKey(e: KeyboardEvent): void {
  e.stopPropagation();
  if (e.key === 'Escape') { collapse(d); return; }
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  chatSend(d, w.id);
}
/** スマホで入力時に前面表示（仕様書 6章、設定「スマホで入力時に前面表示」）. */
function onFocus(): void {
  if (!d.ui.big && w.cfg('expand') && d.env.width < 720) Object.assign(d.ui, { big: w.id, panel: 'none' });
}
function tool(prefix: string): void {
  chatDraft.set(d, w.id, applyTool(input.value, prefix));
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
      <div class="cht scr rev" aria-live="polite">
        <template v-for="mg in msgs" :key="mg.key">
          <div v-if="mg.mine" class="mu">{{ mg.t }}</div>
          <div v-else style="display: flex; flex-direction: column; align-items: flex-start">
            <div class="ma" :class="mg.typing">{{ mg.t }}<span v-if="mg.wait" class="mut">準備ができしだい答えます</span></div>
            <div v-if="mg.acts" class="mact"><button class="nb" aria-label="応答をコピー" @click="chatCopy(d, mg.t)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 18px; height: 18px"><path d="M9 9h10v10H9zM5 15V5h10" /></svg></button><button class="nb" aria-label="もう一度答えさせる" @click="chatAgain(d, w.id, mg.mid)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 18px; height: 18px"><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5" /></svg></button><button class="nb" aria-label="応答を別の端末へ送る" @click="chatSendAway(d, mg.t)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 18px; height: 18px"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" /></svg></button><button class="nb" aria-label="応答をメモに送る" @click="e => choosePlacement(d, MEMO_ID, '送るメモ', e, to => { chatToMemo(d, mg.t, to); })"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 18px; height: 18px"><path d="M5 19l1-4L16.5 4.5l3 3L9 18z" /></svg></button></div>
          </div>
        </template>
        <div v-if="empty && !slot.loading" class="sugg"><button v-for="q in CHAT_SUGG" :key="q" class="chip" @click="chatAsk(d, w.id, q)">{{ q }}</button></div>
      </div>
      <div class="cin">
        <textarea class="inp" rows="1" aria-label="AIへのメッセージ" placeholder="メッセージ" :value="input" :style="{ height: inputHeight(input) + 'px' }" @input="onInput" @keydown="onKey" @focus="onFocus" />
        <button v-if="gen" class="btn" aria-label="生成を止める" @click="chatStop(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="fill: currentColor; stroke: none"><path d="M7 7h10v10H7z" /></svg></button>
        <button v-else class="btn on" aria-label="送信" :disabled="noSend" @click="chatSend(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" /></svg></button>
      </div>
      <div class="ab show">
        <template v-if="bar"><button v-for="ct in CHAT_TOOLS" :key="ct[0]" class="abb" @pointerdown.prevent @click="tool(ct[1])">{{ ct[0] }}</button></template>
        <span class="abs" />
        <button class="abb" aria-label="新しい会話" @click="chatNew(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M5 5.5h14v10H10l-4 3.5v-3.5H5zM12 8v5M9.5 10.5h5" /></svg></button>
        <button class="abb" :aria-label="big ? '元の大きさに戻す' : '大きく表示'" @click="toggleBig"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path :d="big ? SMALL_D : BIG_D" /></svg></button>
      </div>
    </div>
  </WidgetFrame>
</template>
