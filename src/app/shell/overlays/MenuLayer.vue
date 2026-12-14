<script setup lang="ts">
/**
 * その他メニュー (role=menu) と 選択メニュー (role=listbox) `.mnuw` `.mnu` (仕様書 4章「部品の使い場所」, 部品シート 6章).
 * Markup: design/claude-design/Main.dc.html 1975–1984. Geometry and rows: `xVals` / `wMenu` / `mnKey` / `mnDid`.
 * Where popover works the menu goes to the top layer, and where CSS anchor positioning works it is placed by CSS next to
 * the button it opened from (`popover.ts`, P3f-2); elsewhere, and for a menu opened at a point, the JS geometry places it.
 * `.mnuw` stays the catcher for a click outside (it only closes).
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useDash } from '../../context';
import { defOf } from '../../registry/instances';
import {
  MI, closeMenu, hasFilter, menuGeometry, menuHeight, menuKeyTarget, menuRuntime, selectMenuItems, selectOptions, widgetMenuItems, type MenuItem,
} from '../../store/overlays';
import Icon from '../../parts/LineIcon.vue';
import { markAnchor, showTop, topMode, watchAnchor, type TopMode } from './popover';

const d = useDash();
const box = ref<HTMLElement | null>(null);

const opts = computed(() => (d.ui.mn?.kind === 'select' ? selectOptions(d, d.ui.mn.id) : []));
const items = computed<MenuItem[]>(() => {
  const mn = d.ui.mn;
  if (!mn) return [];
  return mn.kind === 'select' ? selectMenuItems(d, mn.id, opts.value) : widgetMenuItems(d, mn.id);
});
const hasQ = computed(() => d.ui.mn?.kind === 'select' && hasFilter(opts.value.length));
const role = computed(() => (d.ui.mn?.kind === 'select' ? 'listbox' : 'menu'));
const label = computed(() => {
  const mn = d.ui.mn;
  if (!mn) return '';
  return mn.kind === 'select' ? d.ui.mnAt?.al ?? '' : (defOf(mn.id) ? d.nameOf(mn.id) : '') + ' の操作';
});
const geo = computed(() => {
  const mn = d.ui.mn;
  if (!mn) return { x: 0, y: 0, origin: '50% 0', dock: '' as const };
  const at = d.ui.mnAt;
  return at ? menuGeometry(mn.kind, at, menuHeight(items.value, hasQ.value)) : { x: mn.x, y: mn.y, origin: mn.origin, dock: mn.dock };
});
/** '' (in `.dash`, JS geometry), 'top' (top layer, JS geometry) or 'anc' (top layer, placed by CSS at the button). */
const mode = ref<TopMode>('');
let stopAnc: (() => void) | null = null;
const boxStyle = computed(() => {
  const g = geo.value;
  if (mode.value === 'anc') return { transformOrigin: g.origin };
  // In the top layer the menu is placed in the window; the board root fills it, but count its offset all the same.
  const o = mode.value === 'top' ? box.value?.closest('.dash')?.getBoundingClientRect() : undefined;
  return { left: String(g.x + (o?.left ?? 0)) + 'px', top: String(g.y + (o?.top ?? 0)) + 'px', transformOrigin: g.origin };
});
const itemCls = (y: MenuItem): string => (y.on && y.kind === 'opt' ? 'on' : '') + (y.bad ? ' bad' : '');

/** Before the render that opens or closes it: choose how it is shown, and mark the button it is anchored to. */
watch(() => d.ui.mn, (mn) => {
  const rt = menuRuntime(d);
  const m = mn && rt.live ? topMode(!!rt.anc && rt.anc.isConnected && geo.value.dock !== 'sheet') : '';
  if (m !== mode.value) showTop(box.value, false);
  mode.value = m;
  markAnchor('mn', m === 'anc' ? rt.anc : null);
  // Placed at the button: if the button goes away while open (it would fall to the top-left corner), stay where it opened,
  // placed by the JS geometry as where anchor positioning does not work (closing would lose a filter being typed).
  stopAnc?.();
  stopAnc = m === 'anc' && rt.anc ? watchAnchor(rt.anc, () => { stopAnc = null; mode.value = 'top'; markAnchor('mn', null); }) : null;
}, { flush: 'pre' });
onBeforeUnmount(() => { stopAnc?.(); markAnchor('mn', null); });
/** After that render (`.mnuw` shown, `popover` set): put it in the top layer. */
watch([() => d.ui.mn, mode], ([mn, m]) => { showTop(box.value, !!mn && !!m); }, { flush: 'post' });

/** Focus on open: the filter, the chosen option, or the first row (prototype `mnDid`). */
watch(() => d.ui.mn, (mn) => {
  const rt = menuRuntime(d);
  if (!mn || !rt.focus) return;
  rt.focus = false;
  void nextTick(() => {
    const el = box.value?.querySelector<HTMLElement>('.mnf') ?? box.value?.querySelector<HTMLElement>('.mi.on') ?? box.value?.querySelector<HTMLElement>('[data-mi]');
    el?.focus();
  });
}, { flush: 'post' });

function onKey(e: KeyboardEvent): void {
  e.stopPropagation();
  const el = box.value;
  if (!el) return;
  const its = Array.from(el.querySelectorAll<HTMLElement>('[data-mi]'));
  const i = its.indexOf(document.activeElement as HTMLElement);
  const k = e.key;
  if (k === 'Escape') { e.preventDefault(); closeMenu(d, true); return; }
  if (k === 'Tab') { closeMenu(d, false); return; }
  const inInput = (e.target as HTMLElement | null)?.tagName === 'INPUT';
  const j = menuKeyTarget(its.map(b => b.textContent ?? ''), i, k, inInput, e.ctrlKey || e.metaKey || e.altKey);
  if (j === null) return;
  e.preventDefault();
  its[j]?.focus();
}
function onBg(e: MouseEvent): void {
  if (e.target instanceof Element && e.target.classList.contains('mnuw')) closeMenu(d, true);
}
function onQ(e: Event): void {
  d.ui.mnQ = (e.target as HTMLInputElement).value;
}
</script>

<template>
  <div class="mnuw" :class="{ open: !!d.ui.mn }" @click="onBg">
    <div
      ref="box"
      class="mnu" :class="{ dock: geo.dock === 'sheet', anc: mode === 'anc' }" :role="role" :aria-label="label"
      :popover="mode ? 'manual' : undefined" :style="boxStyle" @keydown="onKey"
    >
      <input v-if="hasQ" class="inp mnf" type="search" aria-label="絞り込む" placeholder="絞り込む" :value="d.ui.mnQ" @input="onQ">
      <template v-for="(mi, n) in items" :key="n">
        <div v-if="mi.sep" class="msep" role="separator" />
        <button v-if="mi.kind === 'opt'" class="mi" :class="itemCls(mi)" role="option" :aria-selected="mi.on ? 'true' : 'false'" tabindex="-1" data-mi="1" @click="mi.tap()"><Icon v-if="mi.d" :d="mi.d" />{{ mi.l }}</button>
        <button v-if="mi.kind === 'cmd'" class="mi" :class="itemCls(mi)" role="menuitem" tabindex="-1" data-mi="1" @click="mi.tap()"><Icon v-if="mi.d" :d="mi.d" />{{ mi.l }}</button>
        <button v-if="mi.kind === 'chk'" class="mi" :class="itemCls(mi)" role="menuitemcheckbox" :aria-checked="mi.on ? 'true' : 'false'" tabindex="-1" data-mi="1" @click="mi.tap()"><Icon :d="mi.d" />{{ mi.l }}<span v-if="mi.on" class="mck"><Icon :d="MI.chk" :size="18" /></span></button>
      </template>
    </div>
  </div>
</template>
