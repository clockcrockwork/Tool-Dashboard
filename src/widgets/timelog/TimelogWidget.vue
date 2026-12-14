<script setup lang="ts">
/**
 * タイムログ (timelog) — 2×3, vd. 入力欄＋定型の言葉の帯＋今日の記録位置の帯＋縦のタイムライン（新しいものが下）.
 * Prototype: Main.dc.html section data-w="timelog"; `logKey`, `logPhrases`, `logs`, `logMarks`, `dayNow`, `none.timelog`,
 * `ab.timelog`, `addLog()`. 人前では隠すの既定がオン（登録の `priv`）。打刻（punch）からも行が足される.
 */
import { computed } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { BY_DAY, BY_MINUTE, useShownBy } from '../shared/time';
import type { TimelogData } from './data';
import { LOG_PHRASES, addLog, dayNowPos, logMarks, logRows, nextLogId } from './timelog';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const data = computed(() => w.data<TimelogData>());
const rows = computed(() => logRows(data.value.logs, !!w.cfg('sec')));
/** 記録の印は日の単位、今の線は分の単位で動かす（毎秒描き直さない、#30。線の位置は1分で 0.07%）. */
const day = useShownBy(d, w.id, BY_DAY);
const minute = useShownBy(d, w.id, BY_MINUTE);
const marks = computed(() => logMarks(data.value.logs, day.value));
const dayNow = computed(() => dayNowPos(minute.value));
const bar = computed(() => (w.cfg('bar') ? 'show' : ''));

function add(text: string): boolean {
  const t = d.now();
  const logs = addLog(data.value.logs, text, t, nextLogId(data.value.logs, t));
  if (!logs) return false;
  w.setData<TimelogData>({ logs });
  return true;
}
function onKey(e: KeyboardEvent): void {
  e.stopPropagation();
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
  const el = e.target as HTMLInputElement;
  if (add(el.value)) el.value = '';
}
</script>

<template>
  <WidgetFrame>
    <div class="in u-col u-g10">
      <input class="inp" placeholder="いま何してる？" aria-label="タイムログに記録" @keydown="onKey">
      <div class="ab" :class="bar">
        <button v-for="t in LOG_PHRASES" :key="t" class="abb" @pointerdown.prevent @click="add(t)">{{ t }}</button>
      </div>
      <div role="img" aria-label="今日の記録位置" class="u-rel u-fn tl-day">
        <span v-for="(l, i) in marks" :key="i" class="tl-mark" :style="{ left: l }" />
        <span class="tl-now" :style="{ left: dayNow }" />
      </div>
      <div class="mut num u-flex u-jb u-fs-xs tl-ticks" aria-hidden="true"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>
      <ol class="scr rev u-m0 u-p0 u-f1 u-minh0 u-flex tl-log">
        <li v-if="!rows.length" class="empt">欄に書いて Enter か、下の定型ボタンで記録します</li>
        <li v-for="lg in rows" :key="lg.id" class="tl"><span class="cap num tlt">{{ lg.t }}</span><span class="tld" aria-hidden="true" /><span class="tx">{{ lg.x }}</span></li>
      </ol>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.tl-mark { position: absolute; top: 0; bottom: 0; width: 3px; border-radius: 2px; background: var(--c1); }
.tl-now { position: absolute; top: -3px; bottom: -3px; width: 2px; border-radius: 2px; background: var(--text); }
.ab { margin: -6px -6px -6px; }
.tl-day { height: 10px; border-radius: 99px; background: var(--fill); }
.tl-ticks { margin-top: -6px; }
.tl-log { list-style: none; flex-direction: column-reverse; }
.empt { list-style: none; }
</style>
