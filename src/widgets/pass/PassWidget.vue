<script setup lang="ts">
/**
 * パスワード生成 (pass) — 2×2. Prototype: Main.dc.html section data-w="pass" (markup 1252–1267); `pw`, `pwLen`, `pwNum`, `pwSym`,
 * `setPwLen`, `togPwNum`, `togPwSym`, `pwGen`, `pwCopy` in `renderVals()` and `gen()`. 乱数は `crypto.getRandomValues` だけ（`pass.ts`）。
 * 生成した文字列も長さ・文字の種類も保存しない（`status.ts`）.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { pwCopy, pwOf, pwRegen } from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
pwOf(d, w.id);
const s = computed(() => pwOf(d, w.id));

const setLen = (e: Event): void => { pwRegen(d, w.id, { len: Number((e.target as HTMLInputElement).value) }); };
const togNum = (): void => { pwRegen(d, w.id, { num: !s.value.num }); };
const togSym = (): void => { pwRegen(d, w.id, { sym: !s.value.sym }); };
const gen = (): void => { pwRegen(d, w.id); };
const copy = (): void => { void pwCopy(d, w.id); };
</script>

<template>
  <WidgetFrame>
    <div class="in" style="flex-direction: column; justify-content: center; gap: 4px">
      <output class="inp" style="display: flex; align-items: center; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--fs-m); white-space: nowrap; overflow: hidden">{{ s.pw }}</output>
      <div class="cvr"><input class="rg" type="range" min="8" max="32" aria-label="長さ" :value="s.len" @input="setLen"><span class="cap num" style="width: 22px; flex: none; text-align: right">{{ s.len }}</span></div>
      <div style="display: flex; gap: 18px">
        <label class="cb"><input type="checkbox" :checked="s.num" @change="togNum">数字</label>
        <label class="cb"><input type="checkbox" :checked="s.sym" @change="togSym">記号</label>
      </div>
      <div style="display: flex; gap: 8px">
        <button class="chip" aria-label="再生成" style="flex: 1; padding: 0" @click="gen"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5" /></svg></button>
        <button class="chip on" aria-label="コピー" style="flex: 1; padding: 0" @click="copy"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M9 9h10v10H9zM5 15V5h10" /></svg></button>
      </div>
    </div>
  </WidgetFrame>
</template>
