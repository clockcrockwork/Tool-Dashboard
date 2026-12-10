<script setup lang="ts">
/**
 * ミュージック (music) — 2×2. ジャケット＋曲名・アーティスト＋進行の帯と時間＋前の曲・再生・一時停止・次の曲.
 * Prototype: Main.dc.html section data-w="music"; `playing`, `playD`, `musicPct`, `musicCur`, `musicDur`, `togglePlay`,
 * `musicPrev`, `musicNext` in `xVals()`.
 * 音を出さない見本（実装ガイド 付録）。再生は継続実行で、外しても・閉じても「再生中」が続く（status.ts）。位置は始めた時刻から計算し、
 * 描き直しは表示中で再生中だけ（1秒、`useShownNow`）。再生中かどうか・位置は保存しない.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { useShownNow } from '../shared/time';
import { TRACK, musicView } from './music';
import { musicOf, musicRestart, musicToggle } from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const run = computed(() => musicOf(d, w.id));
const now = useShownNow(d, w.id);
/** After an operation the face follows at once (not on the next tick). */
/** 止まっている間は位置が変わらないので時刻を読まない（毎秒描き直さない、#30）. */
const v = computed(() => musicView(run.value, run.value.on ? Math.max(now.value, run.value.at) : run.value.at));
</script>

<template>
  <WidgetFrame heading="ミュージックプレイヤー">
    <div class="in" style="flex-direction: column; justify-content: space-between; gap: 8px; padding: 16px">
      <div style="display: flex; align-items: center; gap: 14px; min-height: 0">
        <div aria-hidden="true" style="width: min(38cqh, 40cqw); aspect-ratio: 1; flex: none; border-radius: var(--r3); background: radial-gradient(circle at 30% 28%, var(--a2), transparent 58%), linear-gradient(140deg, var(--a1), var(--fill2)); box-shadow: 0 10px 22px -12px var(--shadow)" />
        <div style="min-width: 0">
          <div style="font-size: var(--fs-l); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">{{ TRACK.title }}</div>
          <div class="mut" style="font-size: var(--fs-m)">{{ TRACK.artist }}</div>
        </div>
      </div>
      <div>
        <div style="height: 5px; border-radius: 99px; background: var(--fill2); overflow: hidden"><div :style="{ height: '100%', width: v.pct, background: 'var(--text)', borderRadius: '99px' }" /></div>
        <div class="mut num" style="display: flex; justify-content: space-between; font-size: var(--fs-s); margin-top: 4px"><span>{{ v.cur }}</span><span>{{ v.dur }}</span></div>
      </div>
      <div style="display: flex; justify-content: center; align-items: center; gap: 10px">
        <button class="btn" aria-label="前の曲" style="background: none" @click="musicRestart(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M18 6v12L9 12zM6 6v12" /></svg></button>
        <button class="btn on" aria-label="再生・一時停止" :aria-pressed="run.on" style="min-width: 52px; min-height: 52px" @click="musicToggle(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 22px; height: 22px"><path :d="v.d" /></svg></button>
        <button class="btn" aria-label="次の曲" style="background: none" @click="musicRestart(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 6v12l9-6zM18 6v12" /></svg></button>
      </div>
    </div>
  </WidgetFrame>
</template>
