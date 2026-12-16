<script setup lang="ts">
/**
 * 共通の枠 `.w` (仕様書 3章「ウィジェットの規約」, 部品シート 7章).
 * Invisible h2 heading + role=group, privacy veil, network mark, state overlay (`.sto`) and the card that replaces the
 * content (`.pmw`: permission request, 準備中) are provided here so tool content never re-implements them. What to draw
 * comes from the registry (実装ガイド 4章「通信と許可の出し方」): the network mark for `net: 'data'` (not for `dl` / `own`),
 * the state overlay for kinds whose `states` include an overlay state. Grid placement comes from the shell.
 *
 * 許可のお願い of a kind with `perm` (現在地・通知・マイク・クリップボード) comes from the shared request (`permCover`,
 * `runtime/permission.ts`): the widget only starts the request from an explicit operation (`askPerm`, or `askNotify` for
 * notifications); a `cover` passed by the widget wins.
 *
 * 人前では隠す comes first (仕様書 3章): while hidden, the overlay and the replacing card are not created at all, and the
 * content is hidden from view and from screen readers (`overrides.css`, also over the 1×1 rule of the prototype CSS).
 */
import { computed } from 'vue';
import { useDash, useWidget, widgetContext } from '../context';
import { OVERLAY_STATES } from '../registry/registry';
import { instanceNo } from '../registry/instances';
import { NAME_KEY } from '../store/validate';
import { IC } from '../parts/icons';
import Icon from '../parts/LineIcon.vue';
import CoverCard from './CoverCard.vue';
import type { WidgetCover } from './cover';
import { permCover } from '../runtime/permission';

const props = withDefaults(defineProps<{
  /** Placement ID. Omit inside a widget: the frame then uses the widget's own context (`useWidget()`). */
  id?: string | undefined;
  /** Override heading (prototype uses longer names for a few widgets). */
  heading?: string;
  /** State classes: s-load / s-stale / s-empty / s-err (仕様書 3章「状態」). */
  stateClass?: string;
  stMsg?: string;
  stAct?: string;
  stSub?: string;
  /** Replaces the content (permission request, 準備中). Null: none. */
  cover?: WidgetCover | null;
  /**
   * The content comes from a real source (P4b: 天気・傘 with Open-Meteo): no 未接続 ring while online (仕様書 2章: the ring
   * marks the sample or an empty display). Offline the filled dot still shows (前回の内容).
   */
  connected?: boolean;
  /** Offline, the last content is shown (false: there is none, so the read-out says only オフライン; review 2026-12-16 #45). */
  kept?: boolean;
}>(), { id: undefined, heading: '', stateClass: '', stMsg: '', stAct: '', stSub: '', cover: null, connected: false, kept: true });
const emit = defineEmits<{ retry: [] }>();

const d = useDash();
const w = props.id !== undefined ? widgetContext(d, props.id) : useWidget();
/** Placement ID (grid area, heading id, peek, selection); `data-w` keeps the kind ID for kind-wide CSS. */
const wid = w.id;
/**
 * The name shown and read out: the placement's own name, else the widget's heading (「RSS ピッカー」) or the kind name, with
 * the number from the second placement on (P3e: 「メモ 2」, 「RSS ピッカー 2」).
 */
const name = computed(() => {
  const own = d.cfg[w.id]?.[NAME_KEY];
  if ((typeof own === 'string' && own !== '') || !props.heading) return d.nameOf(w.id);
  const n = instanceNo(w.id);
  return props.heading + (n >= 2 ? ' ' + String(n) : '');
});
const pos = computed(() => d.layout.value);
const style = computed(() => {
  const L = pos.value;
  const s: Record<string, string> = { gridArea: L.area[wid] ?? '1 / 1 / span 1 / span 1' };
  const ww = L.ww[wid], wh = L.wh[wid];
  if (ww !== undefined) s['--ww'] = String(ww);
  if (wh !== undefined) s['--wh'] = String(wh);
  return s;
});
const offline = computed(() => !d.ui.online);
const veiled = computed(() => d.veiled(wid));
/** 接続の点: only for kinds that fetch content (`net: 'data'`). */
const net = computed(() => w.def.net === 'data');
const overlay = computed(() => w.def.states.some(s => OVERLAY_STATES.includes(s)));
const card = computed<WidgetCover | null>(() => props.cover ?? (w.def.perm.length ? permCover(d, wid) : null));
/** State classes are dropped while hidden, so nothing about the content (empty, failed…) shows or is announced. */
const stCls = computed(() => (veiled.value ? '' : props.stateClass));
</script>

<template>
  <section
    class="w"
    :class="[d.frameClass(wid), stCls]"
    :data-w="w.kind"
    :data-wid="wid"
    role="group"
    :aria-labelledby="'wh-' + wid"
    :style="style"
  >
    <h2 :id="'wh-' + wid" class="vh">{{ name }}</h2>
    <slot name="before" />
    <CoverCard v-if="card && !veiled" :cover="card" :label-id="'pm-' + wid" />
    <div class="veilc">
      <Icon :d="IC.eyeOff" />
      <button class="chip sm" :aria-label="name + 'を表示する'" @click="d.ui.peek = { ...d.ui.peek, [wid]: true }">表示する</button>
    </div>
    <template v-if="net && (offline || !connected)">
      <span class="cdot" :class="offline ? 'offl' : ''" aria-hidden="true" />
      <span class="vh">{{ offline ? (kept ? 'オフライン。前回の内容です' : 'オフラインです') : '未接続。見本のデータです' }}</span>
    </template>
    <template v-if="overlay && !veiled">
      <div class="sto">
        <div class="sk" aria-hidden="true"><span /><span /><span /></div>
        <span class="sp" role="status" aria-label="更新中" />
        <div class="stm"><p>{{ stMsg }}</p><button v-if="stAct" class="chip" @click="emit('retry')">{{ stAct }}</button><p class="cap">{{ stSub }}</p></div>
      </div>
    </template>
    <slot />
  </section>
</template>
