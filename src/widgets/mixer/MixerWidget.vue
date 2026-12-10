<script setup lang="ts">
/**
 * 環境音ミキサー (mixer) — 2×2. 雨・波・風・ノイズの縦の太いスライダー（`.fd` `.vr`）＋再生・停止のボタン.
 * Prototype: Main.dc.html section data-w="mixer"; `faders`, `mixCls`, `mixLabel`, `mixD`, `mixToggle`, `mixInit`, `mixApply`.
 * 継続実行（登録の `run: 'continuous'`）: 音は status.ts が持つので、外しても・閉じても・人前では隠しても鳴り続ける。止めるボタンは
 * 常に見える位置にある（仕様書 3章「音や動きが自動で続くものには必ず止めるボタン」）。音量は保存し、鳴っているかは保存しない.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { faders, mixButton } from './mixer';
import type { MixerData } from './data';
import { mixOf, mixToggle, setMixLevel } from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const fds = computed(() => faders(w.data<MixerData>().levels));
const btn = computed(() => mixButton(mixOf(d, w.id).on));
const onInput = (i: number, e: Event): void => { setMixLevel(d, w.id, i, (e.target as HTMLInputElement).value); };
</script>

<template>
  <WidgetFrame>
    <div class="in" style="flex-direction: column; gap: 8px">
      <div style="flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px">
        <label v-for="fd in fds" :key="fd.i" class="fd"><span class="fdf" :style="{ height: fd.h }" /><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path :d="fd.d" /></svg><input class="vr" type="range" min="0" max="100" :aria-label="fd.label" :value="fd.v" @input="onInput(fd.i, $event)"></label>
      </div>
      <button class="chip" :class="btn.cls" :aria-label="btn.label" style="padding: 0" @click="mixToggle(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path :d="btn.d" /></svg></button>
    </div>
  </WidgetFrame>
</template>
