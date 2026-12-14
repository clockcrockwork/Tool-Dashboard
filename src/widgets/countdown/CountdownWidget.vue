<script setup lang="ts">
/**
 * カウントダウン (countdown) — 2×1. 残り日数の大きな数字＋名前. Prototype: Main.dc.html section data-w="countdown";
 * `cdDays`, `cdLabel` in `renderVals()`. 当日の知らせ（利用者の決定 2026-11-29。開いている間だけ: 実装ガイド 7.2）は
 * 部品ではなく runner.ts が Dashboard の実行管理の中で出す（未配置・未描画でも）。許可のお願いは共通の枠が出す.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { useShownNow } from '../shared/time';
import { countdownDays } from './countdown';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const now = useShownNow(d, w.id);
const days = computed(() => countdownDays(String(w.cfg('date') ?? ''), new Date(now.value)));
const label = computed(() => String(w.cfg('label') ?? ''));
</script>

<template>
  <WidgetFrame>
    <div class="in u-ac u-jc u-g12">
      <span class="num u-fw2 u-lh1 cd-days">{{ days }}</span>
      <div><div class="cap">日</div><div class="u-fs-b u-nowrap">{{ label }}</div></div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.cd-days { font-size: min(54cqh, 24cqw); }
</style>
