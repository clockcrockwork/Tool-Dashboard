<script setup lang="ts">
/**
 * 確認と警告のダイアログ `.dscrim` `.dlg` (仕様書 3章, 5章). Markup: Main.dc.html 692–697.
 * A standard `<dialog>` opened with `showModal()` (仕様書 5章, 実装ガイド 9章, P3b): focus stays inside, everything behind
 * is inert, Esc and the dark backdrop cancel. Focus goes to OK for a notice and to キャンセル for an irreversible
 * confirmation, and returns to the opener when it closes.
 *
 * A dialog that is already open when this mounts (the gallery and stories draw it open as a sample, several on one page)
 * is shown in place with `show()`: not modal, the sheets made inert by hand and the backdrop `.dscrim` taking the tap, as
 * before. The look is the same either way (the `<dialog>` browser styles are undone in overrides.css).
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useDash } from '../../context';

const d = useDash();
const el = ref<HTMLDialogElement | null>(null);
const spec = computed(() => d.ui.dlg);
const okCls = computed(() => (spec.value ? (spec.value.bad ? 'bad' : 'pri') : ''));
const codeEl = ref<HTMLElement | null>(null);
/** The code goes on past the box (below; it wraps, so not to the right): said in words, not only by a scroll bar. */
const more = ref(false);
function measure(): void {
  const c = codeEl.value;
  more.value = !!c && (c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1);
}

/** Shown in place (a sample open at mount) rather than modal. */
let inPlace = false;
let ret: HTMLElement | null = null;
let inerted: Element[] = [];

// Remember the opener synchronously, before the dialog takes focus.
watch(() => d.ui.dlg, (v, old) => {
  if (v && !old && !ret && document.activeElement instanceof HTMLElement) ret = document.activeElement;
}, { flush: 'sync' });

function focusFirst(): void {
  const bs = el.value?.querySelectorAll<HTMLElement>('.dla .chip') ?? [];
  const b = bs.length > 1 ? bs[0] : bs[bs.length - 1];
  b?.focus();
}

function open(): void {
  const dlg = el.value;
  if (!dlg || dlg.open) return;
  if (inPlace) {
    // A sample: it does not take the page's focus (several are drawn at once).
    dlg.show();
    dlg.closest('.dash')?.querySelectorAll('.sheet').forEach((s) => {
      if (s instanceof HTMLElement && !s.inert) { s.inert = true; inerted.push(s); }
    });
    return;
  }
  try { dlg.showModal(); } catch { dlg.show(); }
  void nextTick(focusFirst);
}

function shut(): void {
  const dlg = el.value;
  if (dlg?.open) dlg.close();
  // Once the sample is closed, the next dialog opens as usual (modal).
  inPlace = false;
  inerted.forEach((s) => { if (s instanceof HTMLElement) s.inert = false; });
  inerted = [];
  const r = ret;
  ret = null;
  if (r?.isConnected) r.focus();
}

watch(() => d.ui.dlg, (v, old) => {
  if (v && !old) open();
  else if (!v && old) shut();
  measure();
}, { flush: 'post' });
onMounted(() => {
  if (!d.ui.dlg) return;
  inPlace = true;
  open();
  measure();
});
onBeforeUnmount(() => {
  if (el.value?.open) el.value.close();
  inerted.forEach((s) => { if (s instanceof HTMLElement) s.inert = false; });
});

function onKey(e: KeyboardEvent): void {
  // The board's keys (arrows, Esc → 戻る) stay out while the dialog is open.
  e.stopPropagation();
  if (e.key === 'Escape') { e.preventDefault(); d.dialogCancel(); }
}
/** The browser's own close request (Esc, the Android back): cancel through the store so the dialog stays in step. */
function onCancel(e: Event): void {
  e.preventDefault();
  if (d.ui.dlg) d.dialogCancel();
}
/** A tap on the backdrop of the modal dialog lands on the `<dialog>` itself, outside its box. */
function onClick(e: MouseEvent): void {
  const dlg = el.value;
  if (!dlg || e.target !== dlg) return;
  const r = dlg.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  if (!inside) d.dialogCancel();
}
</script>

<template>
  <div class="dscrim" :class="{ open: !!spec }" aria-hidden="true" @click="d.dialogCancel()" />
  <dialog ref="el" class="dlg" :class="{ open: !!spec }" role="alertdialog" aria-labelledby="dlg-title" aria-describedby="dlg-msg" @keydown="onKey" @cancel="onCancel" @click="onClick">
    <h2 id="dlg-title">{{ spec?.title }}</h2>
    <p id="dlg-msg">{{ spec?.msg }}</p>
    <pre v-if="spec?.code !== undefined" ref="codeEl" class="dlg-code" lang="en" translate="no" tabindex="0" aria-label="コードの中身" aria-describedby="dlg-code-note">{{ spec.code }}</pre>
    <p v-if="spec?.code !== undefined" id="dlg-code-note" class="dlg-note">{{ spec.codeNote }}<template v-if="more">{{ spec.codeNote ? '。' : '' }}枠の下にも続きがあります（スクロールで見られます）</template></p>
    <div class="dla"><button v-if="spec?.two" class="chip" @click="d.dialogCancel()">{{ spec?.cancelLabel ?? 'キャンセル' }}</button><button v-if="spec?.alt" class="chip" @click="d.dialogAlt()">{{ spec.alt.label }}</button><button class="chip" :class="okCls" @click="d.dialogOk()">{{ spec?.okLabel }}</button></div>
  </dialog>
</template>

<style scoped>
/*
 * The code of a script to confirm (P4e): as is (lang="en" for a Latin monospace font), wrapped so nothing hides to the right,
 * scrolling inside when long (the line under it says so), never wider than the dialog.
 */
.dlg:has(.dlg-code) { width: min(480px, calc(100% - 32px)); }
.dlg-code {
  max-height: min(40vh, 320px); margin: 0 0 6px; padding: 8px 10px; overflow: auto; border-radius: var(--r2);
  background: var(--fill); box-shadow: inset 0 0 0 1px var(--line); white-space: pre-wrap; tab-size: 2; overflow-wrap: anywhere;
  /* No Japanese monospace font for the code itself: some draw a backslash as ¥, and this box must show the code as it is. */
  font: 0.75rem/1.5 ui-monospace, "SFMono-Regular", Menlo, Consolas, "DejaVu Sans Mono", monospace;
}
.dlg .dlg-note { margin: 0 0 18px; font-size: var(--fs-s); }
</style>
