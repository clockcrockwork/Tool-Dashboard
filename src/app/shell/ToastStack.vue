<script setup lang="ts">
/** トースト `.toasts` + オフラインの帯 `.offp` (仕様書 2章・5章, 部品シート 6章). Action toasts stay 10s and while hovered/focused. */
import { computed } from 'vue';
import { useDash } from '../context';
import { IC } from '../parts/icons';
import Icon from '../parts/LineIcon.vue';
import type { Toast } from '../store/types';

const d = useDash();
const ICON = { info: IC.toastInfo, ok: IC.toastOk, warn: IC.toastWarn } as const;
const COLOR = { info: 'var(--text)', ok: 'var(--a1)', warn: 'var(--a2)' } as const;
const bottom = computed(() => d.cfgOf('toast', 'pos') === '下');
const shown = computed(() => d.shownToasts());
async function retry(): Promise<void> {
  const ok = await d.retrySave();
  d.toast(ok ? '保存しました' : 'まだ保存できません。空きを作るか、ファイルに保存してください', ok ? 'ok' : 'warn');
}
function exportNow(): void {
  void d.exportFile();
}
function run(t: Toast): void {
  t.act?.fn();
  d.dropToast(t.id);
}
</script>

<template>
  <div
    class="toasts" :class="{ btm: bottom }" role="status" aria-live="polite"
    @pointerenter="d.holdToasts(true)" @pointerleave="d.holdToasts(false)" @focusin="d.holdToasts(true)" @focusout="d.holdToasts(false)"
  >
    <div class="offp" :class="{ open: !d.ui.online }"><Icon :d="IC.offline" :size="18" style="color: var(--a2)" /><span>オフライン。前回の内容を表示しています</span></div>
    <!-- Save problems stay shown until they are gone (利用者の決定 2026-12-08); the toasts that first told stay as they were. -->
    <div class="offp savep" :class="{ open: d.ui.saveFailing && !d.ui.saveBandHidden }" data-save="failing">
      <svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="color: var(--a2)"><path :d="IC.toastWarn" /></svg>
      <span>容量不足で、一部の変更をまだ保存できていません</span>
      <button class="chip" @click="void retry()">もう一度保存</button>
      <button class="chip" @click="exportNow">ファイルに保存</button>
      <button class="chip" aria-label="しまう（下のバーに印が残ります）" @click="d.showSaveBand(false)">しまう</button>
    </div>
    <div class="offp savep" :class="{ open: d.ui.saveLocked > 0 && !d.ui.saveFailing && !d.ui.saveBandHidden }" data-save="locked">
      <svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="color: var(--a2)"><path :d="IC.toastWarn" /></svg>
      <span>この版で読めない保存データがあります。その部分は上書きも保存もしません</span>
      <button class="chip" @click="exportNow">ファイルに保存</button>
      <button class="chip" aria-label="しまう（下のバーに印が残ります）" @click="d.showSaveBand(false)">しまう</button>
    </div>
    <div v-if="shown.more" class="toast more">
      <svg class="i" aria-hidden="true" viewBox="0 0 24 24" :style="{ color: COLOR.info }"><path :d="ICON.info" /></svg>
      <span>ほか {{ shown.more }} 件の知らせがあります</span>
    </div>
    <div v-for="t in shown.list" :key="t.id" class="toast" :class="{ out: t.out }">
      <span v-if="t.spin" class="sp" aria-hidden="true" />
      <svg v-else class="i" aria-hidden="true" viewBox="0 0 24 24" :style="{ color: COLOR[t.kind] }"><path :d="ICON[t.kind]" /></svg>
      <span>{{ d.toastText(t) }}</span>
      <button v-if="t.act" class="chip" style="margin: -8px -12px -8px 4px; font-weight: 600; background: none" @click="run(t)">{{ t.act.label }}</button>
    </div>
  </div>
</template>
