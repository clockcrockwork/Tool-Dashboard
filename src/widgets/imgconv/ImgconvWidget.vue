<script setup lang="ts">
/**
 * 画像変換 (imgconv) — 2×2. ドロップ受け＋集計と全体の進み具合＋ファイル行の一覧（縦2以上）＋左に設定（横3以上×縦2以上・大きく表示）.
 * Prototype: Main.dc.html section data-w="imgconv" (markup 1523–1569); `icv` in `renderVals()`, `icAdd()`, `icConv()`; 仕様書 13章.
 * ファイル行の名前は `<b><span>…</span></b>`（受け渡しの行と同じく、プロトタイプの差し込みの span に `.frow .cn span` が効いた見た目にそろえる）。
 * 端末の中だけで変換する（`convert.ts`）。一覧と画像は保存しない（`status.ts`）。「見本で試す」は開発用のビルドだけ（プロトタイプ専用）。
 */
import { computed, defineAsyncComponent, onUnmounted, ref } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { BIG_D, SMALL_D, isBig, moreOpen, openMore, sizeNow, toggleBig } from '../shared/front';
import { IMG_FMTS, IMG_MAXES, rowView, summary, type ImgFix, type ImgFmt } from './imgconv';
import {
  addFiles, canRerun, clearItems, itemsOf, optOf, removeItem, rerunChanged, retryWith, saveAll, saveItem,
} from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
/** 「見本で試す」: development builds only (the component and its text are not in the production bundle). */
const SampleButton = import.meta.env.DEV ? defineAsyncComponent(() => import('./SampleButton.vue')) : null;
/** A file is dragged over the widget (not saved). */
const over = ref(false);
const root = ref<HTMLElement | null>(null);

const items = computed(() => itemsOf(d, w.id));
const sz = computed(() => sizeNow(d, w.id, w.def));
const list = computed(() => sz.value.big || sz.value.h >= 2);
const side = computed(() => (sz.value.w >= 3 && sz.value.h >= 2) || (sz.value.big && !sz.value.tmp));
const fmt = computed(() => optOf(d, w.id).fmt);
const q = computed(() => Number(w.cfg('q')) || 80);
const max = computed(() => String(w.cfg('max') ?? '元のまま'));
const sum = computed(() => summary(items.value));
const rows = computed(() => (list.value ? items.value.map(x => ({ x, ...rowView(x, side.value, fmt.value, max.value) })) : []));
const has = computed(() => items.value.length > 0);
const big = computed(() => isBig(d, w.id));

function setFmt(f: ImgFmt): void { w.setCfg('fmt', f); }
function cycFmt(): void { setFmt(IMG_FMTS[(IMG_FMTS.indexOf(fmt.value) + 1) % IMG_FMTS.length] ?? 'WebP'); }
function onOver(e: DragEvent): void {
  const dt = e.dataTransfer;
  if (!dt || !Array.from(dt.types).includes('Files')) return;
  e.preventDefault();
  try { dt.dropEffect = 'copy'; } catch { /* read-only */ }
  over.value = true;
}
function onLeave(e: DragEvent): void {
  const ct = e.currentTarget as HTMLElement | null;
  if (ct && e.relatedTarget instanceof Node && ct.contains(e.relatedTarget)) return;
  over.value = false;
}
function onDrop(e: DragEvent): void {
  const fs = e.dataTransfer?.files;
  if (!fs?.length) return;
  e.preventDefault();
  over.value = false;
  void addFiles(d, w.id, Array.from(fs));
}
function onPick(e: Event): void {
  const el = e.target as HTMLInputElement;
  const fs = Array.from(el.files ?? []);
  el.value = '';
  void addFiles(d, w.id, fs);
}
function fixTap(iid: string, fx: ImgFix): void {
  if (fx.kind === 'retry') { void retryWith(d, w.id, iid, fx.k, fx.v); return; }
  // 選び直す: the row goes, and the file picker opens.
  removeItem(d, w.id, iid);
  root.value?.querySelector<HTMLInputElement>('input[type=file]')?.click();
}
onUnmounted(() => { over.value = false; });
</script>

<template>
  <WidgetFrame>
    <div ref="root" class="in icw" :class="over ? 'over' : ''" style="flex-direction: column; gap: 8px; padding: 12px 14px 6px" @dragover="onOver" @dragleave="onLeave" @drop="onDrop">
      <div class="icb">
        <div v-if="side" class="ics">
          <span class="cap">形式</span>
          <div class="seg" role="group" aria-label="書き出す形式"><button v-for="cf in IMG_FMTS" :key="cf" class="sg" :class="cf === fmt ? 'on' : ''" :aria-pressed="cf === fmt" @click="setFmt(cf)">{{ cf }}</button></div>
          <span class="cap" style="margin-top: 8px">{{ fmt === 'PNG' ? '品質（PNGは指定なし）' : '品質 ' + String(q) }}</span>
          <input class="rg" type="range" min="40" max="100" step="5" aria-label="品質" :aria-describedby="'icqn-' + w.id" :value="q" :disabled="fmt === 'PNG'" @input="w.setCfg('q', Number(($event.target as HTMLInputElement).value))">
          <span :id="'icqn-' + w.id" class="vh">{{ fmt === 'PNG' ? 'PNGは劣化しない形式のため品質を使いません' : '' }}</span>
          <span class="cap">長辺（px）</span>
          <div class="seg" role="group" aria-label="長辺の上限"><button v-for="cm in IMG_MAXES" :key="cm" class="sg" :class="cm === max ? 'on' : ''" :aria-pressed="cm === max" @click="w.setCfg('max', cm)">{{ cm }}</button></div>
        </div>
        <div class="icm">
          <label class="drop" :class="!has && list ? 'full' : ''"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path :d="has ? 'M6 12h12M12 6v12' : 'M4 5h16v14H4zM4 15l4.5-4.5 4 4 2.5-2.5 5 5M15.5 9.5h.1'" /></svg><span class="hv">{{ over ? 'ここに放す' : has ? '画像を追加' : '画像をドロップ' }}</span><span class="tc">{{ has ? '画像を追加' : '画像を選ぶ' }}</span><input class="vh" type="file" accept="image/*" multiple @change="onPick"></label>
          <component :is="SampleButton" v-if="SampleButton && !has && list" :id="w.id" />
          <template v-if="has">
            <div class="icsum" aria-live="polite"><b>{{ sum.main }}</b><span class="cap">{{ sum.pct }}</span><span class="cap" style="margin-left: auto">{{ sum.count }}</span></div>
            <span v-if="sum.busy" class="prg" role="progressbar" aria-label="全体の進み具合" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="String(Math.round(sum.p * 100))"><i :style="{ scale: sum.p.toFixed(3) + ' 1' }" /></span>
          </template>
          <div v-if="list && has" class="scr" style="flex: 1; min-height: 0; display: flex; flex-direction: column">
            <div v-for="fr in rows" :key="fr.x.id" class="frow" :class="fr.cls">
              <span v-if="side" class="fth" aria-hidden="true" :style="{ background: fr.x.bg }" />
              <div class="cn"><b><span>{{ fr.n }}</span></b><span>{{ fr.meta }}</span><button v-if="fr.fix" class="jlb frx" @click="fixTap(fr.x.id, fr.fix)">{{ fr.fix.l }}</button><span v-if="fr.bar" class="prg" role="progressbar" :aria-label="fr.pl" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="fr.pv"><i :style="{ scale: fr.p + ' 1' }" /></span></div>
              <button v-if="fr.canDl" class="nb" :aria-label="(fr.x.on ?? fr.x.n) + 'を保存'" @click="saveItem(d, w.id, fr.x.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14" /></svg></button>
              <button class="nb" :aria-label="fr.x.n + 'を一覧から外す'" @click="removeItem(d, w.id, fr.x.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 16px; height: 16px"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg></button>
            </div>
          </div>
        </div>
      </div>
      <div class="ab show">
        <button v-if="!side" class="abb lo" :aria-label="'書き出す形式 ' + fmt + '。押すと切り替え'" style="font-size: var(--fs-m)" @click="cycFmt">{{ fmt }}</button>
        <button v-if="canRerun(d, w.id)" class="abb" @click="rerunChanged(d, w.id)"><span style="display: flex; align-items: center; gap: 4px; font-size: var(--fs-m)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 16px; height: 16px"><path d="M19 12a7 7 0 1 1-2.05-4.95M19 4.5V9h-4.5" /></svg>この設定でもう一度</span></button>
        <span class="abs" />
        <button v-if="sum.done > 0" class="abb" :aria-label="String(sum.done) + '件をすべて保存'" @click="saveAll(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14" /></svg></button>
        <button v-if="has" class="abb lo" aria-label="一覧を空にする" @click="clearItems(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M5 7h14M9.5 7V4.5h5V7M7 7l1 13h8l1-13" /></svg></button>
        <button class="abb" :aria-label="big ? '元の大きさに戻す' : '大きく表示'" @click="toggleBig(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path :d="big ? SMALL_D : BIG_D" /></svg></button><button class="abb more" aria-label="その他の操作" aria-haspopup="menu" :aria-expanded="moreOpen(d, w.id) ? 'true' : 'false'" @click="openMore(d, w.id, $event)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="stroke-width: 3"><path d="M6 12h.1M12 12h.1M18 12h.1" /></svg></button>
      </div>
    </div>
  </WidgetFrame>
</template>
