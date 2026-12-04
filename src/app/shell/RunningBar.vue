<script setup lang="ts">
/**
 * 実行中の表示（利用者の決定 2026-12-04 U5、review #25・#27）: what keeps running after its widget was closed — ポモドーロ,
 * 録音, ミュージック, 環境音 — is listed above the bottom bar with 「止める」. The name opens the widget (moves to it, or uses
 * it without placing). Hidden while nothing runs, in edit mode and while the front view or a dialog is open (an open sheet
 * covers it). While anything runs the grid keeps room for it (`DashboardRoot.vue` `RUNBAR_ROOM`): the bar never covers a widget.
 */
import { computed } from 'vue';
import { useDash } from '../context';
import { runtimeOf } from '../runtime/runtime';

const d = useDash();
const rt = runtimeOf(d);
const items = computed(() => rt.activities());
const open = computed(() => items.value.length > 0 && !d.ui.edit && !d.ui.big && !d.ui.dlg);
</script>

<template>
  <div class="runbar" :class="{ open }" role="region" aria-label="実行中">
    <span v-for="a in items" :key="a.id" class="run">
      <i class="rdot" aria-hidden="true" />
      <button class="rn" :aria-label="a.label + '（実行中）を開く'" @click="d.openWidget(a.id)">{{ a.label }}</button>
      <button class="chip" @click="a.stop()">止める</button>
    </span>
  </div>
</template>
