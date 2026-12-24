<script setup lang="ts">
/**
 * スクリプト (script) — 3×3, vd, multi, 一時利用は 5×4. 切替チップ＋コード欄（色分け）＋入力の取り方＋出力（ログ・結果・エラー）＋
 * 実行・強制停止・再実行・Alt+1〜9（仕様書 12章）.
 * Prototype: Main.dc.html section data-w="script" (markup 1461–1521); `js` in `renderVals()`, `jsKey()`, `scrBtn()`, `scrHot()`.
 *
 * **コードはこのページの中で実行しない**（`engine.ts` の境界の向こう。アプリは別の realm の `sandbox.ts`、P4e）。この端末で書いた・確かめた
 * コードだけをそのまま実行し、それ以外は ▶ で中身を見せて確かめる（`trust.ts`）。Alt+数字は確かめたものだけ。
 * 記録（スクリプトの並び）は非同期の記録の保存先、実行の結果は保存しない（`status.ts`）。人前では隠すの既定はオン（登録の `priv`）。
 * Alt+数字と選んだ文字の覚えは、この部品が描かれている間だけ（プロトタイプはページ全体で常に。docs/lgd/deferred.md）。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { BIG_D, SMALL_D, frontOnFocus, isBig, moreOpen, openMore, sizeNow, toggleBig } from '../shared/front';
import { tempState } from '../shared/temp-state';
import { useFaceClock } from '../shared/time';
import { codeKey, current, inputNote, jsLines, lineRange, msF, resultMeta, secJ, usesInput, type Edit, type ScriptSrc } from './script';
import {
  addNew, copyResult, cycleKey, deleteScript, editScript, hotScript, noteSelection, primeTrust, runOf, scriptClear, scriptHot, scriptRerun, scriptRun, scriptsOf,
  keyOwner, listenKeys, scriptsRec, selectScript, selectedText, setSource,
} from './status';
import { trustNow, trustSeen } from './trust';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const slot = scriptsRec.ensure(d, w.id);
/** 名前とショートカットの欄が開いているか（保存しない）. */
const edOpen = tempState<boolean>(() => false);
const ta = ref<HTMLTextAreaElement | null>(null);
const sx = ref(0);
const sy = ref(0);

const LG_IC: Readonly<Record<string, string>> = { log: 'M9 7l5 5-5 5', warn: 'M12 4l9 16H3zM12 10v4.5M12 17.4v.2', err: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6', info: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 11v5M12 7.8v.2' };
const LG_KN: Readonly<Record<string, string>> = { warn: '警告', err: 'エラー', info: '情報' };
const SRCS: readonly (readonly [ScriptSrc, string])[] = [['man', '手入力'], ['sel', '選んだ文字'], ['clip', 'クリップボード']];

const rec = computed(() => (slot.loading ? { items: [], sel: null } : slot.value));
const cur = computed(() => current(rec.value));
const run = computed(() => runOf(d, w.id));
const sz = computed(() => sizeNow(d, w.id, w.def));
const tool = computed(() => sz.value.big);
const mid = computed(() => !tool.value && sz.value.w >= 3 && sz.value.h >= 3);
const showEd = computed(() => tool.value || mid.value);
const running = computed(() => run.value.phase === 'run');
const onCur = computed(() => !!cur.value && run.value.of === cur.value.id);
const clock = useFaceClock(d, w.id, () => running.value, 200);

const errOn = computed(() => onCur.value && ['fail', 'limit', 'pending'].includes(run.value.phase) && !!run.value.err);
const errLn = computed(() => (onCur.value && run.value.phase === 'fail' ? run.value.err?.ln ?? 0 : 0));
const lines = computed(() => (showEd.value ? (cur.value ? jsLines(cur.value.code) : [[]]).map((t, i) => ({ n: String(i + 1), g: i + 1 === errLn.value ? 'err' : '', t })) : []));
const uses = computed(() => !!cur.value && usesInput(cur.value.code));
const src = computed<ScriptSrc>(() => cur.value?.src ?? 'clip');
const inBad = computed(() => onCur.value && run.value.phase === 'noin' && !!run.value.inErr);
const note = computed(() => inputNote(uses.value, src.value, selectedText(d)));
const logs = computed(() => (showEd.value && (onCur.value || run.value.phase !== 'noin')
  ? run.value.logs.map(x => ({ cls: x.k, d: LG_IC[x.k] ?? LG_IC.log, kn: LG_KN[x.k] ?? '', x: x.x, hasM: x.k !== 'info', m: '+' + msF(x.t) }))
  : []));
const res = computed(() => (onCur.value ? run.value.res : null));
const st = computed(() => {
  const r = run.value;
  let s = '';
  if (r.phase === 'run') s = '実行中 ' + (Math.max(0, clock.value - r.started) / 1000).toFixed(1) + '秒';
  else if (r.phase === 'done') s = '完了 ' + secJ(r.el);
  else if (r.phase === 'fail' || r.phase === 'limit') s = r.err?.ln ? String(r.err.ln) + '行目でエラー' : 'エラー';
  else if (r.phase === 'cancel') s = '強制停止しました';
  else if (r.phase === 'noin') s = '入力を取得できませんでした';
  else if (r.phase === 'pending') s = '実行は準備中です';
  const other = r.of && !onCur.value ? (scriptsOf(d, w.id).items.find(x => x.id === r.of)?.n ?? 'スクリプト') + '：' : '';
  return s ? other + s : '';
});
const canRe = computed(() => !!run.value.last && !!cur.value && run.value.last.id === cur.value.id && !['idle', 'noin'].includes(run.value.phase));
const conEmpty = computed(() => !logs.value.length && !errOn.value && !res.value && !inBad.value);
/** The current code was not written or confirmed on this device (false only once that is known). */
const unsure = computed(() => {
  void trustSeen.v;
  const sc = cur.value;
  return !!sc && trustNow(w.id, sc.id, sc.code) === false;
});
const emptyText = computed(() => (running.value
  ? '実行中…'
  : unsure.value ? '確かめていないコードです。▶ で中身を見てから実行します' : showEd.value ? 'console.log と return の値がここに出ます' : '▶ で実行すると、結果がここに出ます'));
const ed = computed(() => edOpen.get(d, w.id) && !!cur.value);
const bigNow = computed(() => isBig(d, w.id));
const bigAl = computed(() => (showEd.value ? (bigNow.value ? '元の大きさに戻す' : '大きく表示') : 'コードを開く'));
const bigD = computed(() => (showEd.value ? (bigNow.value ? SMALL_D : BIG_D) : 'M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5l-3 14'));
const stId = computed(() => 'jsst-' + w.id);

function pick(sid: string): void {
  selectScript(d, w.id, sid);
  sx.value = 0;
  sy.value = 0;
}
function add(): void {
  addNew(d, w.id);
  edOpen.set(d, w.id, true);
  sx.value = 0;
  sy.value = 0;
}
function applyEdit(e: Edit): void {
  const sc = cur.value;
  if (!sc) return;
  editScript(d, w.id, sc.id, { code: e.value });
  void nextTick(() => {
    const el = ta.value;
    if (!el) return;
    try { el.setSelectionRange(e.a, e.b); } catch { /* detached */ }
  });
}
function onCode(e: Event): void {
  const sc = cur.value;
  if (sc) editScript(d, w.id, sc.id, { code: (e.target as HTMLTextAreaElement).value });
}
function onCodeKey(e: KeyboardEvent): void {
  e.stopPropagation();
  if (!cur.value || e.isComposing || e.keyCode === 229) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); scriptRun(d, w.id); return; }
  const el = e.target as HTMLTextAreaElement;
  if (e.key === 'Escape') { el.blur(); return; }
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const r = codeKey(e.key, e.shiftKey, el.value, el.selectionStart, el.selectionEnd);
  if (!r) return;
  e.preventDefault();
  applyEdit(r);
}
function onManKey(e: KeyboardEvent): void {
  e.stopPropagation();
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); scriptRun(d, w.id); }
  else if (e.key === 'Escape') (e.target as HTMLElement).blur();
}
function onScroll(e: Event): void {
  const el = e.currentTarget as HTMLElement;
  if (el.scrollLeft !== sx.value) sx.value = el.scrollLeft;
  if (el.scrollTop !== sy.value) sy.value = el.scrollTop;
}
/** 「4行目へ」: selects the line (opening the front view first when the code field is not shown). */
function toErr(): void {
  const sc = cur.value;
  const n = errLn.value;
  if (!sc || !n) return;
  if (!showEd.value && !d.ui.big) Object.assign(d.ui, { big: w.id, panel: 'none' });
  void nextTick(() => {
    const el = ta.value;
    if (!el) return;
    const [a, b] = lineRange(sc.code, n);
    el.focus();
    try { el.setSelectionRange(a, b); } catch { /* detached */ }
  });
}

// Alt+数字 and the last selection: while this widget is drawn (prototype: page-wide listeners).
const own = (el: Element | null): boolean => !!el && (el.classList.contains('jsta') || el.classList.contains('jman'));
function selNow(): string {
  try {
    const a = document.activeElement;
    if (a instanceof HTMLTextAreaElement || a instanceof HTMLInputElement) {
      return !own(a) && (a.selectionEnd ?? 0) > (a.selectionStart ?? 0) ? a.value.slice(a.selectionStart ?? 0, a.selectionEnd ?? 0) : '';
    }
    return String(window.getSelection() ?? '');
  } catch { return ''; }
}
function onSel(): void {
  const sc = cur.value;
  if (!sc || sc.src !== 'sel' || !uses.value) return;
  noteSelection(d, selNow());
}
function onHotKey(e: KeyboardEvent): void {
  // Only code written or confirmed on this device; the key of other code is left to the browser (#16 (2)).
  const sc = hotScript(d, w.id, e);
  if (!sc || e.defaultPrevented) return;
  // Two スクリプト with the same key: only one runs (P3e, `keyOwner`).
  if (keyOwner(d, e, document.activeElement) !== w.id) return;
  e.preventDefault();
  e.stopPropagation();
  void scriptHot(d, w.id, sc, selNow());
}
// Whether the scripts may run is found out once their record is here (a shortcut must know at once).
watch(() => rec.value.items, () => { primeTrust(d, w.id); }, { immediate: true });
onMounted(() => {
  listenKeys(d, w.id, true);
  window.addEventListener('keydown', onHotKey, true);
  document.addEventListener('selectionchange', onSel);
});
onUnmounted(() => {
  listenKeys(d, w.id, false);
  window.removeEventListener('keydown', onHotKey, true);
  document.removeEventListener('selectionchange', onSel);
});
</script>

<template>
  <WidgetFrame>
    <div class="in jsw u-col u-g8" :class="tool ? 'tool' : mid ? 'mid' : 'small'">
      <div v-if="tool || sz.h >= 2" class="u-flex u-ac u-g4 u-fn u-minw0">
        <div class="tgts u-f1 u-minw0" role="group" aria-label="スクリプトを選ぶ">
          <button v-for="jq in rec.items" :key="jq.id" class="chip" :class="cur && jq.id === cur.id ? 'on' : ''" :aria-pressed="!!cur && jq.id === cur.id" @click="pick(jq.id)">{{ jq.n }}</button>
          <button class="chip sm js-adj" aria-label="スクリプトを追加" @click="add"><svg class="i u-i16" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 12h12M12 6v12" /></svg></button>
        </div>
        <button class="nb" :class="edOpen.get(d, w.id) ? 'on' : ''" aria-label="名前とショートカット" :aria-expanded="ed" @click="edOpen.set(d, w.id, !edOpen.get(d, w.id))"><svg class="i u-i18" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4" /></svg></button>
      </div>
      <div v-if="ed && cur" class="u-flex u-g6 u-ac u-fn">
        <input class="inp u-mh40 u-f1" aria-label="スクリプトの名前" :value="cur.n" @input="editScript(d, w.id, cur.id, { n: ($event.target as HTMLInputElement).value.slice(0, 24) })" @keydown.stop>
        <button class="chip u-mh40 u-fn u-fs-m" :aria-label="'ショートカット ' + (cur.key ?? 'なし') + '。押すと切り替え'" @click="cycleKey(d, w.id, cur.id)"><svg class="i u-i16" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 7h18v10H3zM6.5 10.5h.1M10 10.5h.1M13.5 10.5h.1M17 10.5h.1M8 14h8" /></svg>{{ cur.key ?? 'なし' }}</button>
        <button class="nb" aria-label="このスクリプトを削除" @click="deleteScript(d, w.id, cur.id)"><svg class="i u-i18" aria-hidden="true" viewBox="0 0 24 24"><path d="M5 7h14M9.5 7V4.5h5V7M7 7l1 13h8l1-13" /></svg></button>
      </div>
      <div class="jsb">
        <div v-if="showEd" class="jse">
          <div class="jsg" aria-hidden="true"><div :style="{ translate: '0 ' + String(-sy) + 'px' }"><div v-for="jl in lines" :key="jl.n" :class="jl.g">{{ jl.n }}</div></div></div>
          <div class="jsc">
            <div class="jshl" aria-hidden="true"><div class="js-lines" :style="{ translate: String(-sx) + 'px ' + String(-sy) + 'px' }"><div v-for="jl in lines" :key="jl.n" class="jl" :class="jl.g"><span v-for="(jt, k) in jl.t" :key="k" :class="jt.c">{{ jt.t }}</span></div></div></div>
            <textarea ref="ta" class="jsta" spellcheck="false" autocapitalize="off" autocomplete="off" :aria-label="(cur ? cur.n : 'スクリプト') + 'のコード（Ctrl+Enterで実行、Escで抜ける）'" :aria-describedby="stId" :placeholder="cur ? '' : '＋ からスクリプトを追加'" :value="cur ? cur.code : ''" @input="onCode" @keydown="onCodeKey" @scroll="onScroll" @focus="frontOnFocus(d, w.id)" />
          </div>
        </div>
        <div class="jsio">
          <div v-if="uses && cur" class="jin">
            <div class="seg" role="group" aria-label="入力の取り方"><button v-for="jy in SRCS" :key="jy[0]" class="sg" :class="src === jy[0] ? 'on' : ''" :aria-pressed="src === jy[0]" @click="setSource(d, w.id, cur.id, jy[0])">{{ jy[1] }}</button></div>
            <textarea v-if="src === 'man'" class="inp jman" aria-label="入力する文字" placeholder="ここに入力" spellcheck="false" :value="cur.man" @input="editScript(d, w.id, cur.id, { man: ($event.target as HTMLTextAreaElement).value.slice(0, 20000) })" @keydown="onManKey" @focus="frontOnFocus(d, w.id)" />
            <p v-if="note && !inBad" class="jinm num">{{ note }}</p>
          </div>
          <div class="jcon" role="log" aria-label="出力">
            <div class="jcl scr">
              <div v-for="(jg, i) in logs" :key="i" class="jlg" :class="jg.cls"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path :d="jg.d" /></svg><span class="vh">{{ jg.kn }}</span><span class="x">{{ jg.x }}</span><span v-if="jg.hasM" class="m num">{{ jg.m }}</span></div>
              <div v-if="errOn && run.err" class="jlg err"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6" /></svg><span class="vh">エラー</span><span class="x">{{ (run.err.ln ? String(run.err.ln) + '行目　' : '') + run.err.x }}</span><button v-if="errLn" class="jlb" @click="toErr">{{ errLn }}行目へ</button></div>
              <div v-if="res" class="jlg res"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M19 5v6a3 3 0 0 1-3 3H6M10 10l-4 4 4 4" /></svg><span class="vh">結果</span><span class="x">{{ res.x === '' ? '（値なし）' : res.x.slice(0, 4000) }}</span><span class="m">{{ resultMeta(res.ty, res.raw) }}</span></div>
              <div v-if="inBad && cur" class="jlg err" role="alert"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 4l9 16H3zM12 10v4.5M12 17.4v.2" /></svg><span class="vh">入力のエラー</span><span class="x">{{ run.inErr }}</span><button v-if="src !== 'man'" class="jlb" @click="setSource(d, w.id, cur.id, 'man')">手入力にする</button></div>
              <p v-if="conEmpty" class="cap u-tc js-empty">{{ emptyText }}</p>
            </div>
          </div>
        </div>
      </div>
      <div class="ab show">
        <button class="abb" :aria-label="running ? '強制停止' : '実行'" @click="scriptRun(d, w.id)"><svg class="i u-solid" aria-hidden="true" viewBox="0 0 24 24"><path :d="running ? 'M7 7h10v10H7z' : 'M8 5.5v13l11-6.5z'" /></svg></button>
        <button v-if="canRe" class="abb lo" aria-label="同じ入力で再実行" @click="scriptRerun(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2.05-4.95M19 4.5V9h-4.5" /></svg></button>
        <span :id="stId" class="cap num u-ell u-minw0 js-st" role="status">{{ st }}</span>
        <span class="abs" />
        <button v-if="res && res.raw !== null" class="abb" aria-label="結果をコピー" @click="copyResult(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M9 9h10v10H9zM5 15V5h10" /></svg></button>
        <button v-if="showEd" class="abb mo" data-late aria-label="出力を消す" @click="scriptClear(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12l5-6h11v12H9zM12 9.5l5 5M17 9.5l-5 5" /></svg></button>
        <button class="abb" :aria-label="bigAl" @click="toggleBig(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path :d="bigD" /></svg></button><button class="abb more" aria-label="その他の操作" aria-haspopup="menu" :aria-expanded="moreOpen(d, w.id) ? 'true' : 'false'" @click="openMore(d, w.id, $event)"><svg class="i js-thick" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 12h.1M12 12h.1M18 12h.1" /></svg></button>
      </div>
    </div>
  </WidgetFrame>
</template>

<style scoped>
.js-lines { width: max-content; min-width: 100%; }
.in { padding: 12px 12px 6px; }
.js-adj { min-width: 36px; padding: 0 8px; }
.js-empty { margin: auto; padding: 8px 12px; }
.js-st { flex: 0 1 auto; padding: 0 6px; }
.js-thick { stroke-width: 3; }
</style>
