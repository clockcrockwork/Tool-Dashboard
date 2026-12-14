<script setup lang="ts">
/**
 * クリップボード履歴 (clip) — 2×2. タップでコピーする行（新しいものが上、最大20件）＋「別の端末へ送る」＋「今の内容を保存」.
 * Prototype: Main.dc.html section data-w="clip"; `clips`, `none.clip`, `clipAdd`, `copy` in `renderVals()` / `xVals()`.
 * 読むときの許可のお願いは共通の仕組み（登録の `perm: ['clipboard']`、共通の枠の置き換え）。人前では隠すの既定はオン（登録の `priv`）。
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { clipRows } from './clip';
import type { ClipData } from './data';
import { clipAdd, clipCopy, clipSend } from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const rows = computed(() => clipRows(w.data<ClipData>().items));
</script>

<template>
  <WidgetFrame heading="クリップボード履歴">
    <div class="in u-col u-g2">
      <div class="scr u-f1 u-minh0 u-flex u-col">
        <p v-if="!rows.length" class="empt">「今の内容を保存」で、クリップボードの中身をここに残します</p>
        <div v-for="cp in rows" :key="cp.id" class="cnr u-mh44"><button class="todo u-f1 u-minw0" :aria-label="cp.aria" @click="clipCopy(d, cp.t)"><svg class="i u-i16 u-mut" aria-hidden="true" viewBox="0 0 24 24"><path d="M9 9h10v10H9zM5 15V5h10" /></svg><span class="tx u-fs-m">{{ cp.t }}</span></button><button class="nb" :aria-label="cp.sendAl" @click="clipSend(d, cp.t)"><svg class="i u-i16" aria-hidden="true" viewBox="0 0 24 24"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" /></svg></button></div>
      </div>
      <button class="chip u-fs-m" @click="clipAdd(d, w.id)"><svg class="i u-i16" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 12h12M12 6v12" /></svg>今の内容を保存</button>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.cnr { gap: 0; }
.tx { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
</style>
