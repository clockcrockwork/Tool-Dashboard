<script setup lang="ts">
/**
 * 受け渡し (share) — 2×3, vd. 送り先の選択＋入力と画像と送るボタン＋送受信の一覧（受け取りの確認のカード）＋貼り付け・つながっている台数・前面表示.
 * Prototype: Main.dc.html section data-w="share" (markup 1571–1604); `shareTargets`・`shareItems`・`shareReqs`・`shareSend`・`rcv` in
 * `renderVals()`; 仕様書 9章.
 * 行の見出しは `<b><span>…</span></b>`: プロトタイプの実行環境は差し込みの値を `<span class="sc-interp">` で包み、それに `.srow .cn span`
 * （小さい文字・薄い色）が効いた見た目が正本の画面なので、同じ入れ子にしてそろえる（docs/lgd/deferred.md「プロトタイプの差し込みの span」）。
 * 送受信は P4（`transport.ts`）。P2 は送っても「未送信」で一覧に残し、送れたとは言わない。人前では隠すの既定はオン（登録の `priv`）。
 */
import { computed, onUnmounted, watch } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { sheetState } from '../../app/store/sheets';
import { isShown } from '../../app/store/visibility';
import { BIG_D, SMALL_D, isBig, toggleBig } from '../shared/front';
import { BY_MINUTE, useShownBy } from '../shared/time';
import type { ShareData } from './data';
import { inputHeight, requestText, rowView, targetsView } from './share';
import {
  accept, decline, draft, itemAct, markSeen, pasteInto, refreshNotice, removeItem, sendDraft, sendImage, setTo, shareRec,
} from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const st = sheetState(d);
const slot = shareRec.ensure(d, w.id);

const to = computed(() => w.data<ShareData>().to);
const targets = computed(() => targetsView(to.value, st.devices, st.nearby, st.lsOn));
const items = computed(() => (slot.loading ? [] : slot.value.items));
/** 「N分前」は分の単位（毎秒描き直さない、#30）. */
const minute = useShownBy(d, w.id, BY_MINUTE);
const rows = computed(() => items.value.filter(x => !x.pending).map(x => ({ x, ...rowView(x, minute.value) })));
const reqs = computed(() => items.value.filter(x => x.pending).map(x => ({ x, text: requestText(x, st.nearby) })));
const input = computed(() => draft.get(d, w.id));
const devCount = computed(() => (st.devices.length ? String(st.devices.length) + '台とつながっています' : '未接続'));
const big = computed(() => isBig(d, w.id));
const shown = computed(() => isShown(d, w.id) && !slot.loading);

// 届いたときの知らせ方: while shown, no bar; after 2.6 s shown, read. When it is not shown, the bar comes back for unread items.
let seenT: ReturnType<typeof setTimeout> | undefined;
watch([shown, () => items.value.some(x => x.dir === 'in' && !x.seen && !x.pending)], ([on, unread]) => {
  clearTimeout(seenT);
  if (slot.loading) return;
  refreshNotice(d, w.id);
  if (on && unread) seenT = setTimeout(() => { if (isShown(d, w.id)) markSeen(d, w.id); }, 2600);
}, { immediate: true });
onUnmounted(() => { clearTimeout(seenT); });

function collapse(): void {
  if (d.ui.big === w.id) toggleBig(d, w.id);
}
function onKey(e: KeyboardEvent): void {
  e.stopPropagation();
  if (e.key === 'Escape') { collapse(); return; }
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  void sendDraft(d, w.id);
}
function onFile(e: Event): void {
  const el = e.target as HTMLInputElement;
  const f = el.files?.[0];
  el.value = '';
  if (f) void sendImage(d, w.id, f);
}
</script>

<template>
  <WidgetFrame>
    <div class="in" style="flex-direction: column; gap: 8px; padding: 12px 14px 8px">
      <div class="tgts" role="group" aria-label="送り先">
        <button v-for="tg in targets" :key="tg.id" class="chip" :class="tg.on ? 'on' : ''" :aria-pressed="tg.on" @click="setTo(d, w.id, tg.id)"><span v-if="tg.dot" class="pdot" :class="tg.dcls" aria-hidden="true" />{{ tg.n }}</button>
      </div>
      <div class="cin">
        <textarea class="inp" rows="1" aria-label="送る文やURL" placeholder="送る文やURL" :value="input" :style="{ height: inputHeight(input) + 'px' }" @input="draft.set(d, w.id, ($event.target as HTMLTextAreaElement).value)" @keydown="onKey" />
        <label class="btn" aria-label="画像を選んで送る" style="cursor: pointer"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h16v14H4zM4 15l4.5-4.5 4 4 2.5-2.5 5 5M15.5 9.5h.1" /></svg><input class="vh" type="file" accept="image/*" @change="onFile"></label>
        <button class="btn on" aria-label="送る" :disabled="!input.trim()" @click="sendDraft(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" /></svg></button>
      </div>
      <div class="scr" style="flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 4px; padding-left: 6px; margin-left: -6px">
        <div v-for="rq in reqs" :key="rq.x.id" class="sreq" role="group" aria-label="受け取りの確認"><span>{{ rq.text }}</span><div class="acts"><button class="chip" @click="decline(d, w.id, rq.x.id)">断る</button><button class="chip pri" @click="accept(d, w.id, rq.x.id)">受け取る</button></div></div>
        <div v-for="si in rows" :key="si.x.id" class="srow" :class="si.cls">
          <span class="sic" aria-hidden="true"><span v-if="si.isImg" class="sth" :style="{ background: si.thumb }" /><svg v-else class="i" viewBox="0 0 24 24"><path :d="si.d" /></svg></span>
          <div class="cn"><b><span>{{ si.title }}</span></b><span>{{ si.meta }}</span></div>
          <button class="nb" :aria-label="si.al" @click="itemAct(d, si.x)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path :d="si.ad" /></svg></button>
          <button class="nb" aria-label="一覧から消す" @click="removeItem(d, w.id, si.x.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 16px; height: 16px"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg></button>
        </div>
        <p v-if="!slot.loading && !rows.length && !reqs.length" class="cap" style="margin: auto; text-align: center">送ったものと届いたものがここに並びます</p>
      </div>
      <div class="ab show">
        <button class="abb" aria-label="クリップボードから貼り付け" @pointerdown.prevent @click="pasteInto(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M9 4h6v3H9zM7 5.5H5v15h14v-15h-2" /></svg></button>
        <span class="abs" />
        <button class="abb" @click="d.openPanel('devices', { devFrom: 'none', sel: null })"><span style="display: flex; align-items: center; gap: 6px; font-size: var(--fs-m)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 18px; height: 18px"><path d="M3 6h12v9H3zM1.5 18h15M17 8h5v11h-5zM19.5 16.5h.1" /></svg>{{ devCount }}</span></button>
        <button class="abb" :aria-label="big ? '元の大きさに戻す' : '大きく表示'" @click="toggleBig(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path :d="big ? SMALL_D : BIG_D" /></svg></button>
      </div>
    </div>
  </WidgetFrame>
</template>
