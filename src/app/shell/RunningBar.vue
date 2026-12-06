<script setup lang="ts">
/**
 * 実行中の表示（利用者の決定 2026-12-04 U5、review #25・#27）: what keeps running after its widget was closed — ポモドーロ,
 * 録音, ミュージック, 環境音 — is listed above the bottom bar with 「止める」. The name opens the widget (moves to it, or uses
 * it without placing). Hidden while nothing runs, in edit mode and while the front view or a dialog is open (an open sheet
 * covers it). While anything runs the grid keeps room for it (`DashboardRoot.vue` `RUNBAR_ROOM`): the bar never covers a widget.
 *
 * When the items do not fit on one line in the width there is (利用者の決定 2026-12-05 U9), the bar becomes one button
 * 「実行中 N件」 that opens the list above it. The switch is by the width, not by a count, and is the same on a PC and a phone;
 * the bar keeps its one-line height either way, so the board area does not change with the number of running things.
 * The one-line width is measured on a hidden copy (`.meas`), so it does not depend on which form is shown.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useDash } from '../context';
import { runtimeOf } from '../runtime/runtime';

const d = useDash();
const rt = runtimeOf(d);
const items = computed(() => rt.activities());
const open = computed(() => items.value.length > 0 && !d.ui.edit && !d.ui.big && !d.ui.dlg);

/** Side margin of the bar inside `.dash` (the CSS `max-width: calc(100% - 16px)`). */
const SIDE = 16;
const bar = ref<HTMLElement | null>(null);
const meas = ref<HTMLElement | null>(null);
const fold = ref(false);
const list = ref(false);
const toggle = ref<HTMLButtonElement | null>(null);

function measure(): void {
  const m = meas.value;
  const host = bar.value?.parentElement;
  if (!m || !host) { fold.value = false; return; }
  const avail = host.clientWidth - SIDE;
  fold.value = avail > 0 && m.scrollWidth > avail;
}

let ro: ResizeObserver | null = null;
function observe(): void {
  ro?.disconnect();
  ro = null;
  if (typeof ResizeObserver === 'undefined') return;
  ro = new ResizeObserver(() => { measure(); });
  if (meas.value) ro.observe(meas.value);
  const host = bar.value?.parentElement;
  if (host) ro.observe(host);
}
watch(() => items.value.length > 0, async (any) => {
  await nextTick();
  if (any) { observe(); measure(); } else { ro?.disconnect(); ro = null; }
}, { immediate: true });
watch(() => items.value.map(a => a.label).join('\n'), async () => { await nextTick(); measure(); });
onBeforeUnmount(() => { ro?.disconnect(); });

// The list closes when it is no longer needed, on Escape and on a press outside it.
watch([open, fold], ([o, f]) => { if (!o || !f) list.value = false; });
const listEl = ref<HTMLElement | null>(null);
function onDown(e: PointerEvent): void {
  const t = e.target as Node | null;
  if (t && (listEl.value?.contains(t) || toggle.value?.contains(t))) return;
  list.value = false;
}
function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return;
  list.value = false;
  toggle.value?.focus();
}
watch(list, (on) => {
  if (on) { document.addEventListener('pointerdown', onDown, true); document.addEventListener('keydown', onKey); }
  else { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey); }
});
onBeforeUnmount(() => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey); });

function openFromList(id: string): void {
  list.value = false;
  d.openWidget(id);
}
</script>

<template>
  <div ref="bar" class="runbar" :class="{ open, fold }" role="region" aria-label="実行中">
    <template v-if="!fold">
      <span v-for="a in items" :key="a.id" class="run">
        <i class="rdot" aria-hidden="true" />
        <button class="rn" :aria-label="a.label + '（実行中）を開く'" @click="d.openWidget(a.id)">{{ a.label }}</button>
        <button class="chip" @click="a.stop()">止める</button>
      </span>
    </template>
    <span v-else class="run">
      <i class="rdot" aria-hidden="true" />
      <button ref="toggle" class="rn" :aria-expanded="list" aria-controls="runlist" @click="list = !list">実行中 {{ items.length }}件</button>
    </span>
  </div>
  <div v-if="open && fold && list" id="runlist" ref="listEl" class="runlist" role="list" aria-label="実行中の一覧">
    <div v-for="a in items" :key="a.id" class="run" role="listitem">
      <i class="rdot" aria-hidden="true" />
      <button class="rn" :aria-label="a.label + '（実行中）を開く'" @click="openFromList(a.id)">{{ a.label }}</button>
      <button class="chip" @click="a.stop()">止める</button>
    </div>
  </div>
  <!-- The one-line form, never shown: its width decides whether the bar folds. -->
  <div v-if="items.length" ref="meas" class="runbar meas" aria-hidden="true" inert>
    <span v-for="a in items" :key="a.id" class="run">
      <i class="rdot" />
      <button class="rn" tabindex="-1">{{ a.label }}</button>
      <button class="chip" tabindex="-1">止める</button>
    </span>
  </div>
</template>
