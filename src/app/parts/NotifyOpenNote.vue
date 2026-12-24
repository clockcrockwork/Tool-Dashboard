<script setup lang="ts">
/**
 * 通知の案内（実装ガイド 7.2「閉じている間の知らせ」、p2a-followup.md 3章、deferred.md「P5c」）. 設定パネルが `perm: ['notify']` の種類の
 * 最後（「外したウィジェットは…」の下）に出す（種類ごとに書かない）。Web Push は使わないので、閉じている間は知らせない.
 * 通知の設定がオンなら、いまの許可の状態と、できること（許可する・試す）も出す（`notifyHelp`）.
 */
import { computed, ref } from 'vue';
import { useDash } from '../context';
import { OPEN_ONLY_NOTE, notifyHelp, notifyOn, notifyPermOf, requestNotify, tryNotify } from '../runtime/notify';

const props = defineProps<{ id: string }>();
const d = useDash();
/** An answer that keeps the shared state (closed, then refused) still changes what the browser says. */
const asked = ref(0);
const help = computed(() => {
  void asked.value; void notifyPermOf(d);
  return notifyOn(d, props.id) ? notifyHelp() : null;
});
async function act(): Promise<void> {
  if (help.value?.act?.kind === 'try') { await tryNotify(d); return; }
  await requestNotify(d);
  asked.value++;
}
</script>

<template>
  <p class="cap u-m-t6 u-tc">{{ OPEN_ONLY_NOTE }}</p>
  <template v-if="help">
    <p v-if="help.text" class="cap u-m-t6 u-tc">{{ help.text }}</p>
    <button v-if="help.act" class="chip u-w100 u-mt6 u-jc" @click="act">{{ help.act.label }}</button>
  </template>
</template>
