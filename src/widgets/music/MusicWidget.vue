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
    <div class="in u-col u-jb u-g8">
      <div class="u-flex u-ac u-g14 u-minh0">
        <div aria-hidden="true" class="u-sq u-fn mu-art" />
        <div class="u-minw0">
          <div class="u-ell u-fs-l u-fw5">{{ TRACK.title }}</div>
          <div class="mut u-fs-m">{{ TRACK.artist }}</div>
        </div>
      </div>
      <div>
        <div class="u-clip mu-track"><div class="mu-fill" :style="{ width: v.pct }" /></div>
        <div class="mut num u-flex u-jb u-fs-s u-mt4"><span>{{ v.cur }}</span><span>{{ v.dur }}</span></div>
      </div>
      <div class="u-flex u-jc u-ac u-g10">
        <button class="btn u-bgnone" aria-label="前の曲" @click="musicRestart(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M18 6v12L9 12zM6 6v12" /></svg></button>
        <button class="btn on mu-play" aria-label="再生・一時停止" :aria-pressed="run.on" @click="musicToggle(d, w.id)"><svg class="i u-i22" aria-hidden="true" viewBox="0 0 24 24"><path :d="v.d" /></svg></button>
        <button class="btn u-bgnone" aria-label="次の曲" @click="musicRestart(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 6v12l9-6zM18 6v12" /></svg></button>
      </div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.mu-fill { height: 100%; background: var(--text); border-radius: 99px; }
.in { padding: 16px; }
.mu-art { width: min(38cqh, 40cqw); border-radius: var(--r3); background: radial-gradient(circle at 30% 28%, var(--a2), transparent 58%), linear-gradient(140deg, var(--a1), var(--fill2)); box-shadow: 0 10px 22px -12px var(--shadow); }
.mu-track { height: 5px; border-radius: 99px; background: var(--fill2); }
.mu-play { min-width: 52px; min-height: 52px; }
</style>
