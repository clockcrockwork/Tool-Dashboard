<script setup lang="ts">
/**
 * 表 (table) — 3×3, vd, multi. セルを直接編集する表＋行・列の追加と削除＋固定行・固定列＋書き出し（CSV・TSV・Markdown のコピーとファイル）.
 * Prototype: Main.dc.html section data-w="table" (markup 1430–1459); `tb`, `tbMove()`, `tbText()` in `renderVals()`.
 * 記録は非同期の記録の保存先（`status.ts`）。読み込み中は表を作らない。人前では隠すの既定はオン（登録の `priv`）。
 */
import { computed, nextTick, ref } from 'vue';
import { useDash, useWidget } from '../../app/context';
import WidgetFrame from '../../app/shell/WidgetFrame.vue';
import { BIG_D, SMALL_D, isBig as bigNow, moreOpen, openMore, toggleBig } from '../shared/front';
import { cellView, colName, fmtName, moveTarget, type TableSel } from './table';
import {
  editCell, select, selOf, tableAddCol, tableAddRow, tableCopy, tableCycFixC, tableCycFixR, tableCycFmt, tableDelCol, tableDelRow,
  tableRec, tableSave,
} from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
const w = useWidget(props.id);
const slot = tableRec.ensure(d, w.id);
const root = ref<HTMLElement | null>(null);

const t = computed(() => slot.value);
const sel = computed(() => selOf(d, w.id));
const rows = computed(() => (slot.loading ? [] : t.value.rows.map((row, r) => ({
  cls: r === t.value.fixR - 1 ? 'fy' : '',
  cells: row.map((v, c) => ({ v, r, c, id: String(r) + '-' + String(c), ...cellView(t.value, r, c, sel.value) })),
}))));
const fmt = computed(() => fmtName(t.value.fmt));
const big = computed(() => bigNow(d, w.id));
const delRowAl = computed(() => (sel.value ? String(sel.value[0] + 1) + '行目を削除' : '最後の行を削除'));
const delColAl = computed(() => (sel.value ? colName(sel.value[1]) + '列を削除' : '最後の列を削除'));

function focusCell(s: TableSel): void {
  if (!s) return;
  void nextTick(() => {
    const el = root.value?.closest('.w')?.querySelector<HTMLInputElement>('[data-cell="' + String(s[0]) + '-' + String(s[1]) + '"]');
    if (!el) return;
    el.focus();
    try { el.select(); } catch { /* not selectable */ }
  });
}
function move(r: number, c: number, dr: number, dc: number, grow: boolean): void {
  const m = moveTarget(t.value, r, c, dr, dc, grow);
  if (!m) return;
  if (m.add) {
    const cols = t.value.rows[0]?.length ?? 1;
    tableRec.set(d, w.id, { ...t.value, rows: [...t.value.rows.map(x => [...x]), new Array<string>(cols).fill('')] });
  }
  focusCell([m.r, m.c]);
}
function onKey(e: KeyboardEvent, r: number, c: number): void {
  e.stopPropagation();
  if (e.isComposing || e.keyCode === 229) return;
  const el = e.target as HTMLInputElement;
  const len = el.value.length;
  const cols = t.value.rows[0]?.length ?? 1;
  if (e.key === 'Tab') { e.preventDefault(); move(r, c, 0, e.shiftKey ? -1 : 1, !e.shiftKey); }
  else if (e.key === 'Enter') { e.preventDefault(); move(r, c, e.shiftKey ? -1 : 1, 0, !e.shiftKey); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); move(r, c, 1, 0, false); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(r, c, -1, 0, false); }
  else if (e.key === 'ArrowLeft' && el.selectionStart === 0 && el.selectionEnd === 0 && c > 0) { e.preventDefault(); move(r, c, 0, -1, false); }
  else if (e.key === 'ArrowRight' && el.selectionStart === len && el.selectionEnd === len && c < cols - 1) { e.preventDefault(); move(r, c, 0, 1, false); }
  else if (e.key === 'Escape') el.blur();
}
function onInput(e: Event, r: number, c: number): void {
  editCell(d, w.id, r, c, (e.target as HTMLInputElement).value);
}
</script>

<template>
  <WidgetFrame>
    <div ref="root" class="in" style="flex-direction: column; gap: 6px; padding: 10px 10px 6px">
      <div class="tbw">
        <table class="tb" aria-label="表の中身">
          <tbody>
            <tr v-for="(tw, ri) in rows" :key="ri" :class="tw.cls">
              <td v-for="tc in tw.cells" :key="tc.id" :class="tc.cls" :style="{ top: tc.top, left: tc.left }"><input class="tci" :aria-label="tc.al" :data-cell="tc.id" :value="tc.v" @input="onInput($event, tc.r, tc.c)" @keydown="onKey($event, tc.r, tc.c)" @focus="select(d, w.id, [tc.r, tc.c])"></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="ab show">
        <button class="abb" aria-label="下に行を追加" @click="focusCell(tableAddRow(d, w.id))"><span style="display: flex; align-items: center; gap: 4px; font-size: var(--fs-m)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 16px; height: 16px"><path d="M6 12h12M12 6v12" /></svg>行</span></button>
        <button class="abb" aria-label="右に列を追加" @click="focusCell(tableAddCol(d, w.id))"><span style="display: flex; align-items: center; gap: 4px; font-size: var(--fs-m)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 16px; height: 16px"><path d="M6 12h12M12 6v12" /></svg>列</span></button>
        <button class="abb lo" :aria-label="delRowAl" @click="tableDelRow(d, w.id)"><span style="display: flex; align-items: center; gap: 4px; font-size: var(--fs-m)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 16px; height: 16px"><path d="M6 12h12" /></svg>行</span></button>
        <button class="abb lo" :aria-label="delColAl" @click="tableDelCol(d, w.id)"><span style="display: flex; align-items: center; gap: 4px; font-size: var(--fs-m)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="width: 16px; height: 16px"><path d="M6 12h12" /></svg>列</span></button>
        <button class="abb lo" :class="t.fixR ? 'on' : ''" aria-label="見出しとして固定する行の数" style="font-size: var(--fs-m)" @click="tableCycFixR(d, w.id)">固定行 {{ t.fixR }}</button>
        <button class="abb lo" :class="t.fixC ? 'on' : ''" aria-label="見出しとして固定する列の数" style="font-size: var(--fs-m)" @click="tableCycFixC(d, w.id)">固定列 {{ t.fixC }}</button>
        <span class="abs" />
        <button class="abb lo" aria-label="書き出す形式を切り替える" style="font-size: var(--fs-m)" @click="tableCycFmt(d, w.id)">{{ fmt }}</button>
        <button class="abb" :aria-label="fmt + 'でコピー'" @click="tableCopy(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M9 9h10v10H9zM5 15V5h10" /></svg></button>
        <button class="abb" :aria-label="fmt + 'のファイルに保存'" @click="tableSave(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14" /></svg></button>
        <button class="abb" :aria-label="big ? '元の大きさに戻す' : '大きく表示'" @click="toggleBig(d, w.id)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path :d="big ? SMALL_D : BIG_D" /></svg></button><button class="abb more" aria-label="その他の操作" aria-haspopup="menu" :aria-expanded="moreOpen(d, w.id) ? 'true' : 'false'" @click="openMore(d, w.id, $event)"><svg class="i" aria-hidden="true" viewBox="0 0 24 24" style="stroke-width: 3"><path d="M6 12h.1M12 12h.1M18 12h.1" /></svg></button>
      </div>
    </div>
  </WidgetFrame>
</template>
