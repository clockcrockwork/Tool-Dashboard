<script setup lang="ts">
/**
 * Root `.dash`: wallpaper, the horizontally snapping screen grid, widgets, and the operation layer
 * (bottom bar, sheets, toasts…). Ported from design/claude-design/Main.dc.html (markup 686–2016).
 */
import { computed, inject, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue';
import { provideDash } from '../context';
import type { Dashboard } from '../store/store';
import { AUTO_FOCUS_KIND } from '../registry/registry';
import { kindOf } from '../registry/instances';
import { FULLSCREEN, WIDGETS, WIDGET_RUNNERS } from '../../widgets';
import { runtimeOf, startRuntime } from '../runtime/runtime';
import { OWNER_KEY } from '../runtime/owner';
import { FIRED_KEY } from '../runtime/fired';
import { tabTitle, unreadTotal } from '../store/overlays';
import { IC } from '../parts/icons';
import Icon from '../parts/LineIcon.vue';
import BottomNav from './BottomNav.vue';
import RunningBar from './RunningBar.vue';
import ToastStack from './ToastStack.vue';
import SheetsHost from './sheets/SheetsHost.vue';
import OverlaysHost from './overlays/OverlaysHost.vue';
import PendingWidget from './PendingWidget.vue';
import FullScreenStub from './FullScreenStub.vue';
import { fullScreenViews, gridPlacements } from './render';
import { syncBackHistory } from './history';

const props = defineProps<{
  dash: Dashboard;
  /**
   * Ties the browser / phone back to the open layers (`history.ts`, 仕様書 7章). Only the app turns it on; stories and the
   * gallery draw several dashboards on one page.
   */
  history?: boolean;
}>();
const d = props.dash;
const owner = inject(OWNER_KEY, null);
const fired = inject(FIRED_KEY, undefined);
provideDash(d);

const root = ref<HTMLElement | null>(null);
const pages = ref<HTMLElement | null>(null);
const sap = ref<HTMLElement | null>(null);

const L = computed(() => d.layout.value);
const theme = computed(() => d.g.gs.theme ?? 'auto');
const hg = computed(() => L.value.gap / 2);
const padT = computed(() => 14 + d.env.sat);
/**
 * While something runs (実行中の表示, `RunningBar.vue`) the grid leaves room above the bottom bar for it, so the bar never
 * covers the last row. The number of rows stays (cells get a little shorter), so nothing moves to another page.
 */
const RUNBAR_ROOM = 56;
const running = computed(() => runtimeOf(d).activities().length > 0);
const padB = computed(() => 66 + d.env.sab + (running.value ? RUNBAR_ROOM : 0));
const gridStyle = computed(() => ({
  gridTemplateColumns: 'repeat(' + String(L.value.total * L.value.cols) + ', ' + String(L.value.cw) + 'px)',
  gridTemplateRows: 'repeat(' + String(L.value.rows) + ', minmax(0, 1fr))',
  gap: String(L.value.gap) + 'px',
  padding: String(padT.value) + 'px ' + String(hg.value) + 'px ' + String(padB.value) + 'px',
  scrollPaddingInline: String(hg.value) + 'px',
}));
const snaps = computed(() => Array.from({ length: L.value.total }, (_v, i) => '1 / ' + String(i * L.value.cols + 1) + ' / span 1 / span 1'));
/**
 * Placements rendered in the grid: placed ones, or the one open for temporary use; `lazy` kinds only near the current
 * screen or in front (`render.ts`). Keyed and passed by placement ID; the component is looked up by kind, so no kind
 * needs its own branch here. A kind without an implementation shows 「準備中」 (`PendingWidget`, review #9).
 */
const shown = computed(() => gridPlacements(d));
// The store's list of implemented kinds (`d.isReady`) decides, so the shell and 「＋ 追加」 agree (one source).
const viewOf = (id: string): Component => (d.isReady(kindOf(id)) ? WIDGETS[kindOf(id)] : undefined) ?? PendingWidget;
/** Edit-mode marks for pinned / size-locked / hidden-in-public widgets (部品シート 7章「編集中の固定の印」). */
const marks = computed(() => {
  if (!d.ui.edit) return [];
  return shown.value.filter(id => !d.g.off[id] && !d.pgOn(id)).map(id => ({
    id, area: L.value.area[id] ?? '', p: !!d.g.pins[id], l: !!d.g.lockSz[id], v: d.veilsRecord(id),
  })).filter(m => m.p || m.l || m.v);
});
const empties = computed(() => L.value.empty.map((e, gi) => (e ? { gi, area: '1 / ' + String((L.value.first[gi] ?? 0) * L.value.cols + 1) + ' / span ' + String(L.value.rows) + ' / span ' + String(L.value.cols) } : null)).filter(x => x !== null));
/**
 * Full-screen screens of the layout (`pg`, 仕様書 2章「全画面ウィジェット」). The kind's view, or the shell's stand-in while
 * 人前では隠す hides it (the view is not created) or when the kind has no full-screen view yet.
 */
const fullViews = computed(() => fullScreenViews(d).map((s) => {
  const view = FULLSCREEN[kindOf(s.id)];
  const mode = d.veiled(s.id) ? 'veil' as const : view ? null : 'pending' as const;
  return { id: s.id, view, mode };
}));
const sheetModal = computed(() => ['global', 'index', 'add', 'help', 'devices'].includes(d.ui.panel));
const scrimOpen = computed(() => !!d.ui.big && (!d.g.off[d.ui.big] || d.ui.temp === d.ui.big));

function openAddFor(gi: number): void {
  d.openPanel('add', { addFrom: 'empty', tgt: d.g.groups[gi]?.id ?? null, sel: null });
}

// ----- screen movement: animate only the last screen (実装ガイド 2章「画面切替」) -----
let pend: number | null = null;
let pendTimer: ReturnType<typeof setTimeout> | undefined;
function scrollTo(p: number, smooth: boolean): void {
  const sc = pages.value;
  if (!sc) return;
  pend = p;
  clearTimeout(pendTimer);
  pendTimer = setTimeout(() => { pend = null; }, 900);
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const anim = smooth && !calm;
  const cw = sc.clientWidth || 1;
  const cur = Math.round(sc.scrollLeft / cw);
  if (anim && Math.abs(p - cur) > 1) sc.scrollTo({ left: (p - Math.sign(p - cur)) * cw, behavior: 'auto' });
  sc.scrollTo({ left: p * cw, behavior: anim ? 'smooth' : 'auto' });
}
let scrollTimer: ReturnType<typeof setTimeout> | undefined;
let raf = 0;
function onScroll(e: Event): void {
  const el = e.currentTarget as HTMLElement;
  if (!el.clientWidth) return;
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => {
    pend = null;
    const q = Math.round(el.scrollLeft / el.clientWidth);
    if (q !== d.ui.page) d.ui.page = q;
  }, 140);
  if (pend !== null || raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    const p = Math.round(el.scrollLeft / el.clientWidth);
    if (p !== d.ui.page) d.ui.page = p;
  });
}
let wheelAt = 0;
function onWheel(e: WheelEvent): void {
  if (!d.g.gs.wheel) return;
  const t = e.target as Element | null;
  const box = t?.closest?.('.scr,.pvw,.mdta,.sheet,.tbw') as HTMLElement | null;
  if (box && box.scrollHeight > box.clientHeight + 1) {
    const top = Math.abs(box.scrollTop), room = box.scrollHeight - box.clientHeight;
    if (box.classList.contains('rev') || (e.deltaY < 0 ? top > 0 : top < room - 1)) return;
  }
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || Math.abs(e.deltaY) < 24) return;
  const now = Date.now();
  if (wheelAt && now - wheelAt < 650) return;
  wheelAt = now;
  d.go(d.page + (e.deltaY > 0 ? 1 : -1));
}
function onKey(e: KeyboardEvent): void {
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.key === 'ArrowRight') { e.preventDefault(); d.next(); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); d.prev(); }
  else if (e.key === 'Home') { e.preventDefault(); d.goHome(); }
  else if (e.key === 'Escape') { e.preventDefault(); d.back(); }
  else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); d.undo(); }
  else if (!d.g.gs.keys1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) return;
  else if (e.key === '/') { e.preventDefault(); Object.assign(d.ui, { panel: d.ui.panel === 'index' ? 'none' : 'index', sel: null, edit: false }); }
  else if (e.key === ',') Object.assign(d.ui, { panel: d.ui.panel === 'global' ? 'none' : 'global', sel: null, edit: false });
  else if (e.key === 'e') Object.assign(d.ui, { edit: !d.ui.edit, panel: 'none', sel: null });
  else if (/^[1-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) d.go(Number(e.key) - 1);
}
function onGridClick(e: MouseEvent): void {
  if (!d.ui.edit || d.ui.big) return;
  const el = (e.target as Element | null)?.closest?.('[data-wid]');
  if (!el) { Object.assign(d.ui, { panel: 'none', sel: null }); return; }
  Object.assign(d.ui, { sel: el.getAttribute('data-wid'), panel: 'widget' });
}

// ----- environment -----
const cleanups: (() => void)[] = [];
function measure(): void {
  const sc = pages.value;
  d.env.width = sc?.clientWidth || window.innerWidth || 1440;
  d.env.height = sc?.clientHeight || window.innerHeight || 900;
  const fs = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  d.env.fontScale = fs / 16;
  if (sap.value) {
    const cs = getComputedStyle(sap.value);
    d.env.sat = Math.round(parseFloat(cs.paddingTop) || 0);
    d.env.sab = Math.round(parseFloat(cs.paddingBottom) || 0);
  }
}
function listen<K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void, capture = false): void {
  window.addEventListener(type, fn, capture);
  cleanups.push(() => { window.removeEventListener(type, fn, capture); });
}

onMounted(() => {
  cleanups.push(d.start());
  // 実行管理: alarms and pomodoro finish by their deadline while the Dashboard runs, placed or not (runtime/runtime.ts).
  // 担当のタブ（P3a）があれば、担当の答えがそろってから始める（起動の直後の期限を「担当が未定」で落とさない）.
  if (owner) {
    let gone = false;
    cleanups.push(() => { gone = true; });
    void owner.ready.then(() => { if (!gone) cleanups.push(startRuntime(d, WIDGET_RUNNERS, fired ? { owner, fired } : { owner })); });
  } else cleanups.push(startRuntime(d, WIDGET_RUNNERS));
  d.onGo = (p, smooth) => { scrollTo(p, smooth); };
  measure();
  const ro = new ResizeObserver(() => { measure(); fixScroll(); });
  if (pages.value) ro.observe(pages.value);
  cleanups.push(() => { ro.disconnect(); });
  const mqDark = window.matchMedia('(prefers-color-scheme: dark)');
  const mqFine = window.matchMedia('(pointer: fine)');
  const sync = (): void => { d.env.prefersDark = mqDark.matches; d.env.finePointer = mqFine.matches; };
  sync();
  mqDark.addEventListener('change', sync);
  cleanups.push(() => { mqDark.removeEventListener('change', sync); });
  d.ui.online = navigator.onLine;
  listen('online', () => { d.ui.online = true; });
  listen('offline', () => { d.ui.online = false; });
  // 未読があるとタブ名に「(N)」（仕様書 9章「タブが裏にある」、利用者の決定 2026-11-30）. Counts only, never content.
  const baseTitle = tabTitle(document.title, 0);
  cleanups.push(watch(() => unreadTotal(d), (n) => { document.title = tabTitle(baseTitle, n); }, { immediate: true }));
  cleanups.push(() => { document.title = baseTitle; });
  const iv = setInterval(() => { d.ui.t = d.now(); }, 1000);
  cleanups.push(() => { clearInterval(iv); });
  // #p=3 opens that screen in this tab only (仕様書 2章).
  const m = /[#&]p=(\d+)/.exec(window.location.hash);
  const start = m ? Math.max(0, Number(m[1]) - 1) : d.homeIndex();
  if (start > 0) d.go(start, false);
  if (props.history) cleanups.push(syncBackHistory(d, window, { onPop: () => { showPage(d.ui.page); } }));
  // Focus the search box on open for mouse users (仕様書 2章).
  if (mqFine.matches && d.g.gs.autoq && d.ui.tour < 0 && !d.g.off[AUTO_FOCUS_KIND]) {
    // Widgets load asynchronously; wait (up to ~2s) until the search box exists.
    let tries = 0;
    const tryFocus = (): void => {
      const q = root.value?.querySelector<HTMLInputElement>('[data-wid="' + AUTO_FOCUS_KIND + '"] input');
      if (q) { q.focus({ preventScroll: true }); return; }
      if (++tries < 120) requestAnimationFrame(tryFocus);
    };
    requestAnimationFrame(tryFocus);
  }
});
onBeforeUnmount(() => { cleanups.forEach(f => { f(); }); d.onGo = null; });

function fixScroll(): void {
  const sc = pages.value;
  if (!sc) return;
  const x = d.page * sc.clientWidth;
  if (Math.abs(sc.scrollLeft - x) > 1) sc.scrollLeft = x;
}
watch(() => [L.value.total, L.value.cols, L.value.cw], () => { requestAnimationFrame(fixScroll); });
/** `#p=3` for the screen shown. The entry keeps its state (the back levels of `history.ts`). */
function showPage(p: number): void {
  try { window.history.replaceState(window.history.state, '', '#p=' + String(p + 1)); } catch { /* sandboxed */ }
}
watch(() => d.ui.page, showPage);
</script>

<template>
  <div
    ref="root"
    class="dash u-rel u-clip"
    :class="{ edit: d.ui.edit, narrow: d.env.width < 720 }"
    :data-theme="theme"
    tabindex="0"
    :style="d.rootVars()"
    @keydown="onKey"
  >
    <div class="amb" aria-hidden="true" />
    <div ref="sap" class="sap" aria-hidden="true" />
    <div class="scrim" :class="{ open: scrimOpen }" aria-hidden="true" @click="d.back()" />

    <div
      ref="pages"
      class="pages"
      :inert="!!d.ui.dlg || (sheetModal && !d.ui.big) || undefined"
      :style="gridStyle"
      @scroll="onScroll"
      @wheel="onWheel"
      @click="onGridClick"
    >
      <div v-for="(area, i) in snaps" :key="'s' + i" class="snap" aria-hidden="true" :style="{ gridArea: area }" />
      <div v-for="mk in marks" :key="'m' + mk.id" class="wmk" aria-hidden="true" :style="{ gridArea: mk.area }">
        <Icon v-if="mk.p" :d="IC.pin" /><Icon v-if="mk.l" :d="IC.lock" /><Icon v-if="mk.v" :d="IC.eyeOff" />
      </div>
      <div v-for="em in empties" :key="'e' + em.gi" class="db-empty" :style="{ gridArea: em.area }">
        <button class="chip" @click="openAddFor(em.gi)"><Icon :d="IC.plus" :size="18" />ウィジェットを追加</button>
      </div>
      <component :is="viewOf(id)" v-for="id in shown" :id="id" :key="id" />
      <template v-for="fs in fullViews" :key="'fs-' + fs.id">
        <FullScreenStub v-if="fs.mode" :id="fs.id" :mode="fs.mode" />
        <component :is="fs.view" v-else :id="fs.id" />
      </template>
    </div>

    <div class="sscrim" :class="{ open: sheetModal }" aria-hidden="true" @click="d.back()" />
    <div class="epill" :class="{ open: d.ui.edit && d.ui.panel === 'none' && !d.ui.big }" role="status">編集中：ウィジェットをタップすると設定できます</div>
    <SheetsHost />
    <ToastStack />
    <OverlaysHost />
    <RunningBar />
    <BottomNav />
  </div>
</template>

<style scoped>
.db-empty { display: grid; place-items: center; z-index: 1; }
</style>
