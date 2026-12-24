<script setup lang="ts">
/**
 * ウィジェットの設定 (仕様書 3章「設定パネルの構成は固定」, prototype markup Main.dc.html 1919–1973).
 * Fixed order: サイズ, 大きさを固定, 位置を固定 (+矢印), 人前では隠す, 固有の項目, 項目の編集, 置くボード, 並び順, このボードから外す.
 * No scrim: tapping another widget re-selects. Docked opposite the selected widget.
 */
import { computed } from 'vue';
import { useDash } from '../../context';
import { type Field, type FieldValue } from '../../registry/registry';
import { NAME_KEY, NAME_MAX, SRC_KEY } from '../../store/validate';
import { defaultNameOf } from '../../store/store';
import { defOf, kindOf } from '../../registry/instances';
import { ITEM_ICONS, iconPath } from '../../registry/icons';
import {
  ITEM_WIDGETS, addItem, bulkAddLinks, canNudge, fieldCheck, hideSelected, itemsOf, moveToBoard, nudgePin, parseBulkLinks, patchItem,
  readIconFile, recordChoices, removeItem, selectExpanded, selectLabel, setFullScreenOn, setWidgetSize, settingsOpen, settingsTarget, sheetState,
  shiftOrder, togglePin, toggleSizeLock, toggleWidgetVeil, widgetDock,
} from '../../store/sheets';
import { IC } from '../../parts/icons';
import { choiceAsMenu } from '../../parts/choice';
import Icon from '../../parts/LineIcon.vue';
import FieldRow from '../../parts/FieldRow.vue';
import NotifyOpenNote from '../../parts/NotifyOpenNote.vue';
import NumStepper from '../../parts/NumStepper.vue';
import SegChoice from '../../parts/SegChoice.vue';
import SelectButton from '../../parts/SelectButton.vue';
import SizeGrid from '../../parts/SizeGrid.vue';
import SwitchToggle from '../../parts/SwitchToggle.vue';
import { SI } from './sheetIcons';
import { openSel } from './selectMenu';
import { WIDGET_CFG_CONFIRM } from '../../../widgets';
import { linkFieldErr } from '../../../widgets/links/links';
import { OPEN_METEO_CREDIT } from '../../../widgets/weather/forecast';
import TokenField from '../../../widgets/github/TokenField.vue';
import FeedsField from '../../../widgets/rss/FeedsField.vue';

const d = useDash();
const st = sheetState(d);

const sel = computed(() => settingsTarget(d));
const def = computed(() => (sel.value ? defOf(sel.value) : undefined));
const open = computed(() => settingsOpen(d));
const dock = computed(() => widgetDock(d, sel.value));
const L = computed(() => d.layout.value);
const full = computed(() => !!sel.value && d.pgOn(sel.value));
const size = computed(() => (sel.value ? d.sizeOf(sel.value) : ([1, 1] as const)));
const sizeText = computed(() => (full.value ? '全画面' : String(size.value[0]) + '×' + String(size.value[1])));
const locked = computed(() => !!sel.value && !!d.g.lockSz[sel.value]);
const pin = computed(() => (sel.value ? d.g.pins[sel.value] : undefined));
const pinPos = computed(() => (pin.value ? String(pin.value[1] + 1) + '列 ' + String(pin.value[2] + 1) + '行' : ''));
const pinMiss = computed(() => !!sel.value && !!L.value.pinMiss[sel.value]);
const MOVES = [['左へ', -1, 0, SI.left], ['上へ', 0, -1, SI.up], ['下へ', 0, 1, SI.down], ['右へ', 1, 0, SI.right]] as const;
const veilOn = computed(() => !!sel.value && d.veilOf(sel.value));
/**
 * 通知を使う種類 (`perm: ['notify']`): the shared sentence that notices arrive only while the page is open (実装ガイド 7.2).
 * Put last, under the closing note, so the fixed order of the panel (仕様書 3章) does not move.
 */
const notifies = computed(() => !!def.value?.perm.includes('notify'));
const curGi = computed(() => (sel.value ? L.value.pos[sel.value]?.gi ?? -1 : -1));
// ----- 名前と記録 (P3e): only for a kind that can be placed more than once, once it has a second placement.
const many = computed(() => !!sel.value && !!def.value?.multi && d.g.order.filter(x => kindOf(x) === kindOf(sel.value ?? '')).length > 1);
const ownName = computed(() => { const v = sel.value ? d.cfg[sel.value]?.[NAME_KEY] : undefined; return typeof v === 'string' ? v : ''; });
const autoName = computed(() => (sel.value ? defaultNameOf(sel.value) : ''));
const recChoices = computed(() => (many.value && sel.value ? recordChoices(d, sel.value) : []));
const users = computed(() => (many.value && sel.value ? d.sharersOf(sel.value).map(x => d.nameOf(x)) : []));
const usesOther = computed(() => !!sel.value && d.ownerOf(sel.value) !== sel.value);
/** The owner hides in public and this placement does not: it hides too (`veilsRecord`, レビュー 2026-12-13 #41). */
const ownerVeils = computed(() => (sel.value && usesOther.value && !d.veilOf(sel.value) ? d.nameOf(d.ownerOf(sel.value)) : ''));
/** 「記録」 names a placement that uses another record itself (another tab, a file): not in effect (`ownerOf` is one step). */
/** A placement this one reads (グラフの「表」, P4a) hides in public and this one does not: it hides too (レビュー 2026-12-15 #44). */
/** 天気・傘を Open-Meteo から取るとき（P4b）: 何を外へ送るかと出典. */
const wxNote = computed(() => {
  const id = sel.value;
  if (!id || !['weather', 'rain'].includes(kindOf(id)) || d.cfgOf(id, 'fd') !== 'Open-Meteo') return '';
  const here = d.cfgOf(id, 'loc') === '現在地' ? '丸めた位置（約1km）' : '都市の位置';
  return here + 'を取得先に送ります。位置は保存しません。最後の予報だけをこの端末に残します（書き出しには入りません）。' + OPEN_METEO_CREDIT;
});
/** GitHub PR を GitHub から取るとき（P4c）: トークンの欄（この端末にだけ置く。設定には入れない）. */
const ghLive = computed(() => !!sel.value && kindOf(sel.value) === 'github' && d.cfgOf(sel.value, 'fd') === 'GitHub');
/** RSS を中継から取るとき（P4d）: 購読するフィードの行と、中継に入れるこのページのオリジン. */
const rssLive = computed(() => !!sel.value && kindOf(sel.value) === 'rss' && d.cfgOf(sel.value, 'fd') === '中継');
const rssNote = computed(() => (rssLive.value ? '中継の設定（ALLOWED_ORIGINS）に、このページのオリジン ' + location.origin + ' を入れます。取ったフィードは端末に残しません。' : ''));
const readVeils = computed(() => {
  const id = sel.value;
  if (!id || d.veilOf(id)) return '';
  const owner = d.ownerOf(id);
  return d.sourcesOf(id).filter(x => x !== owner && d.veilOf(x)).map(x => '「' + d.nameOf(x) + '」').join('・');
});
const srcIdle = computed(() => {
  const s = sel.value ? d.cfg[sel.value]?.[SRC_KEY] : undefined;
  return sel.value && typeof s === 'string' && s !== '' && !usesOther.value && d.g.order.includes(s) ? d.nameOf(s) : '';
});

// ----- fields (registry f: tg / sg / st / rg / tx / tm / dt)
type FieldView = { f: Field; v: FieldValue | undefined; kind: 'tg' | 'seg' | 'sel' | 'st' | 'rg' | 'fx'; fid: string };
const fields = computed<FieldView[]>(() => {
  const id = sel.value;
  if (!id || !def.value) return [];
  // Prototype-only settings (`dev`, e.g. 傘の「サンプル」) are not in production builds (実装ガイド 付録「確認用の機能」).
  // A field tied to another setting (`on`, P4a) is shown only while that setting has one of its values.
  const shown = (f: Field): boolean => !f.on || f.on[1].includes(String(d.cfgOf(id, f.on[0])));
  return def.value.f.filter(f => (!f.dev || import.meta.env.DEV) && shown(f)).map(f => {
    // A value the check refused (e.g. a cleared time) is shown from the draft until it becomes valid.
    const dk = id + '.' + f.k;
    const v = dk in st.draft ? st.draft[dk] : d.cfgOf(id, f.k);
    const kind: FieldView['kind'] = f.t === 'tg' ? 'tg' : f.t === 'sg' ? (f.pick || choiceAsMenu(f.o ?? []) ? 'sel' : 'seg') : f.t === 'st' ? 'st' : f.t === 'rg' ? 'rg' : 'fx';
    return { f, v, kind, fid: 'ff-' + id + '-' + f.k };
  });
});
const segOpts = (f: Field): readonly (readonly [string, string])[] => (f.o ?? []).map(o => [o, o] as const);
function fx(fv: FieldView): { it: string; w: string; bad: boolean; err: string; hint: string; desc: string } {
  const id = sel.value ?? '';
  const ck = fieldCheck(id, fv.f.k, fv.v, d.ui.t);
  const bad = !!(ck.err && st.touched[id + '.' + fv.f.k]);
  const t = fv.f.t;
  return {
    it: t === 'dt' ? 'date' : t === 'tm' ? 'time' : fv.f.k === 'url' ? 'url' : 'text',
    w: t === 'tm' ? '9.5em' : t === 'dt' ? '12em' : '100%',
    bad, err: bad ? ck.err ?? '' : '', hint: bad ? '' : ck.hint ?? '',
    desc: bad ? fv.fid + '-e' : ck.hint ? fv.fid + '-h' : '',
  };
}
function touch(k: string): void { st.touched = { ...st.touched, [k]: true }; }
/** Saved only when valid (same check as restore/import); otherwise kept as a draft so the field can show the error. */
function writeField(id: string, k: string, v: FieldValue, final = false): void {
  const dk = id + '.' + k;
  const draft = { ...st.draft };
  if (final ? d.setCfgFinal(id, k, v) : d.setCfg(id, k, v)) delete draft[dk]; else draft[dk] = v;
  st.draft = draft;
}
/**
 * A kind may ask first (`WIDGET_CFG_CONFIRM`, e.g. AIチャットの「会話を保存」をオフ): written on 「OK」 only. What is confirmed is
 * irreversible, so that change is not undone by 「元に戻す」 (`setCfgFinal`; review 2026-12-05 #29).
 */
function setField(k: string, v: FieldValue): void {
  const id = sel.value;
  if (!id) return;
  const ask = WIDGET_CFG_CONFIRM[kindOf(id)];
  if (!ask) { writeField(id, k, v); return; }
  void ask(d, id, k, v).then((spec) => {
    if (spec) d.confirm({ ...spec, onOk: () => { writeField(id, k, v, true); } });
    else writeField(id, k, v);
  });
}
const val = (e: Event): string => (e.target as HTMLInputElement).value;

// ----- items (ハビット・クイックリンク)
const hasItems = computed(() => !!sel.value && ITEM_WIDGETS.includes(kindOf(sel.value)));
const isLinks = computed(() => !!sel.value && kindOf(sel.value) === 'links');
const items = computed(() => {
  const id = sel.value;
  if (!id || !hasItems.value) return [];
  return itemsOf(d, id).map((it, i) => {
    // The same check as opening the link (review 2026-12-08 #22: full-width input, no scheme or a mail address differed).
    const err = st.touched['link.' + String(it.id)] ? linkFieldErr(String(it.url ?? '')) : null;
    return { it, i, d: iconPath(it.ic), open: st.pick === it.id, ubad: !!err, uerr: err ?? '' };
  });
});
const bulkNo = computed(() => !parseBulkLinks(st.bulkTx).length);
function onFile(e: Event, itemId: number): void {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = '';
  const id = sel.value;
  if (!id) return;
  readIconFile(d, f, url => { patchItem(d, id, itemId, { img: url }); st.pick = null; });
}
</script>

<template>
  <aside class="sheet" :class="[dock, open ? 'open' : '']" aria-label="ウィジェットの設定">
    <div class="sh"><span class="st">{{ sel && def ? d.nameOf(sel) : '' }}</span><button class="nb" aria-label="設定を閉じる" @click="d.closePanel()"><Icon :d="IC.close" /></button></div>
    <div class="fld u-as u-mt8"><span class="ws-size">サイズ <span class="num mut">{{ sizeText }}</span></span>
      <SizeGrid :size="size" :min="def?.min ?? [1, 1]" :max="def?.max ?? [4, 3]" :cols="L.cols" :rows="L.rows" :locked="locked" :can-full="!!def?.pg" :full="full" @pick="(w, h) => sel && setWidgetSize(d, sel, w, h)" @full="sel && setFullScreenOn(d, sel)" />
    </div>
    <FieldRow label="大きさを固定"><SwitchToggle :model-value="locked" label="大きさを固定" @update:model-value="sel && toggleSizeLock(d, sel)" /></FieldRow>
    <FieldRow label="位置を固定"><SwitchToggle :model-value="!!pin" label="位置を固定" :disabled="full" @update:model-value="sel && togglePin(d, sel)" /></FieldRow>
    <template v-if="pin">
      <FieldRow><template #label>位置 <span class="num mut">{{ pinPos }}</span></template><div role="group" aria-label="位置を動かす" class="u-flex u-g4">
        <button v-for="m in MOVES" :key="m[0]" class="btn" :aria-label="'1マス' + m[0] + '動かす'" :disabled="!sel || !canNudge(d, sel, m[1], m[2])" @click="sel && nudgePin(d, sel, m[1], m[2])"><Icon :d="m[3]" /></button>
      </div></FieldRow>
      <p v-if="pinMiss" class="cap u-m-b6">この画面の大きさでは固定した位置に置けないため、空いている場所に並べています。</p>
    </template>
    <FieldRow label="人前では隠す"><SwitchToggle :model-value="veilOn" label="人前では隠す" @update:model-value="sel && toggleWidgetVeil(d, sel)" /></FieldRow>
    <template v-if="many && sel">
      <div class="fld2"><label for="wname">ウィジェットの名前</label><input id="wname" class="inp" type="text" :maxlength="NAME_MAX" :placeholder="autoName" :value="ownName" aria-describedby="wname-h" @input="writeField(sel, NAME_KEY, val($event))" @keydown.stop><span id="wname-h" class="cap">同じ種類のウィジェットを見分ける名前です。空にすると「{{ autoName }}」になります。</span></div>
      <FieldRow v-if="recChoices.length" label="記録"><SelectButton label="記録" :value="selectLabel(d, 'src')" :expanded="selectExpanded(d, 'src')" @open="e => openSel(d, 'src', '記録', e)" /></FieldRow>
      <p v-if="usesOther" class="cap u-m-b6">ほかのウィジェットと同じ記録を見ています。このウィジェットの記録は消えずに残り、「このウィジェットの記録」に戻すと元に戻ります。<template v-if="ownerVeils">記録の持ち主の「{{ ownerVeils }}」が人前では隠すので、中身を隠している間はこのウィジェットも隠れます。</template></p>
      <p v-else-if="srcIdle" class="cap u-m-b6">「{{ srcIdle }}」はほかの記録を使っているので、このウィジェットは自分の記録を使っています。</p>
      <p v-else-if="users.length" class="cap u-m-b6">{{ users.map(n => '「' + n + '」').join('・') }}がこの記録を使っています。</p>
    </template>

    <template v-for="fv in fields" :key="fv.f.k">
      <div v-if="fv.kind === 'fx'" class="fld2"><label :for="fv.fid">{{ fv.f.l }}</label><input :id="fv.fid" class="inp" :class="fx(fv).bad ? 'err' : ''" :type="fx(fv).it" :value="String(fv.v ?? '')" :aria-invalid="fx(fv).bad ? 'true' : 'false'" :aria-describedby="fx(fv).desc || undefined" :style="{ width: fx(fv).w }" @input="setField(fv.f.k, val($event))" @blur="touch(sel + '.' + fv.f.k)" @keydown.stop><span v-if="fx(fv).hint" :id="fv.fid + '-h'" class="cap">{{ fx(fv).hint }}</span><span v-if="fx(fv).bad" :id="fv.fid + '-e'" class="ferr"><Icon :d="SI.err" />{{ fx(fv).err }}</span></div>
      <FieldRow v-else :label="fv.f.l">
        <SelectButton v-if="fv.kind === 'sel'" :label="fv.f.l" :value="selectLabel(d, 'f:' + fv.f.k)" :expanded="selectExpanded(d, 'f:' + fv.f.k)" @open="e => openSel(d, 'f:' + fv.f.k, fv.f.l, e)" />
        <NumStepper v-else-if="fv.kind === 'st'" :model-value="Number(fv.v)" :min="fv.f.min ?? 0" :max="fv.f.max ?? 100" :step="fv.f.step ?? 1" :unit="fv.f.u ?? ''" :label="fv.f.l" @update:model-value="v => setField(fv.f.k, v)" />
        <SwitchToggle v-else-if="fv.kind === 'tg'" :model-value="!!fv.v" :label="fv.f.l" @update:model-value="v => setField(fv.f.k, v)" />
        <SegChoice v-else-if="fv.kind === 'seg'" :options="segOpts(fv.f)" :model-value="String(fv.v)" :label="fv.f.l" @update:model-value="v => setField(fv.f.k, v)" />
        <div v-else-if="fv.kind === 'rg'" class="cvr"><input class="rg" type="range" :min="fv.f.min" :max="fv.f.max" :aria-label="fv.f.l" :value="Number(fv.v)" @input="setField(fv.f.k, Number(val($event)))"><span class="cap num u-tr ws-fval">{{ fv.v }}</span></div>
      </FieldRow>
    </template>
    <p v-if="wxNote" class="cap u-m-b6">{{ wxNote }}</p>
    <TokenField v-if="ghLive && sel" :fid="'ff-' + sel + '-token'" />
    <p v-if="rssNote" class="cap u-m-b6">{{ rssNote }}</p>
    <FeedsField v-if="rssLive && sel" :id="sel" />
    <p v-if="readVeils" class="cap u-m-b6">{{ readVeils }}が人前では隠すので、中身を隠している間はこのウィジェットも隠れます。</p>

    <template v-if="hasItems && sel">
      <div class="sl">項目</div>
      <template v-for="ir in items" :key="ir.it.id">
        <div class="itr"><button class="btn" :class="ir.open ? 'on' : ''" aria-label="アイコンを選ぶ" :aria-expanded="ir.open ? 'true' : 'false'" @click="st.pick = ir.open ? null : ir.it.id"><Icon v-if="!ir.it.img" :d="ir.d" /><img v-else class="hbi" alt="" :src="ir.it.img"></button><input class="inp" aria-label="名前" placeholder="名前" :value="ir.it.label" @input="patchItem(d, sel, ir.it.id, { label: val($event) })" @keydown.stop><button class="nb" aria-label="この項目を削除" @click="removeItem(d, sel, ir.it.id)"><Icon :d="IC.close" :size="16" /></button></div>
        <template v-if="isLinks"><div class="itr u-mt4"><input class="inp" :class="ir.ubad ? 'err' : ''" type="url" inputmode="url" aria-label="リンク先のURL" :aria-invalid="ir.ubad ? 'true' : 'false'" :aria-describedby="ir.ubad ? 'lu-' + ir.i : undefined" placeholder="https://" :value="ir.it.url ?? ''" @input="patchItem(d, sel, ir.it.id, { url: val($event) })" @blur="touch('link.' + ir.it.id)" @keydown.stop></div><span v-if="ir.ubad" :id="'lu-' + ir.i" class="ferr u-mt4"><Icon :d="SI.err" />{{ ir.uerr }}</span></template>
        <div v-if="ir.open" class="ipg" role="group" aria-label="アイコン">
          <button v-for="ic in ITEM_ICONS" :key="ic[0]" class="nb" :class="!ir.it.img && ir.it.ic === ic[0] ? 'on' : ''" :aria-label="ic[1]" :aria-pressed="!ir.it.img && ir.it.ic === ic[0] ? 'true' : 'false'" @click="patchItem(d, sel, ir.it.id, { ic: ic[0], img: null }); st.pick = null"><Icon :d="ic[2]" /></button>
          <label class="nb u-ptr" aria-label="画像を読み込む"><Icon :d="SI.image" /><input class="vh" type="file" accept="image/*" @change="onFile($event, ir.it.id)"></label>
        </div>
      </template>
      <template v-if="isLinks">
        <div class="sl">まとめて追加</div>
        <textarea class="inp ws-bulk" aria-label="URLをまとめて貼り付け" aria-describedby="bulkn" placeholder="https://example.com 例のサイト" :value="st.bulkTx" @input="st.bulkTx = val($event)" @keydown.stop />
        <p id="bulkn" class="cap ws-bulk-note">1行に1つ。URLと名前は空白で区切ります。ブラウザのブックマークを書き出したファイル（HTML）の中身も貼れます。</p>
        <button class="chip u-w100 u-mt6" :disabled="bulkNo" @click="sel && bulkAddLinks(d, sel)">貼り付けたリンクを追加</button>
      </template>
      <button class="chip u-w100 u-mt8" @click="addItem(d, sel)"><Icon :d="IC.plus" :size="18" />項目を追加</button>
    </template>

    <div class="sl">置くボード</div>
    <div class="u-flex u-wrap u-g6">
      <template v-if="d.g.groups.length <= 4"><button v-for="(gr, gi) in d.g.groups" :key="gr.id" class="chip sm" :class="curGi === gi ? 'on' : ''" :aria-pressed="curGi === gi ? 'true' : 'false'" @click="sel && moveToBoard(d, sel, gr.id)">{{ gr.n }}</button></template>
      <SelectButton v-else label="置くボード" :value="selectLabel(d, 'move')" :expanded="selectExpanded(d, 'move')" @open="e => openSel(d, 'move', '置くボード', e)" />
    </div>
    <div class="fld u-mt6"><span>並び順</span><div class="u-flex u-g6"><button class="btn" aria-label="前へ移動" @click="sel && shiftOrder(d, sel, -1)"><Icon :d="SI.left" /></button><button class="btn" aria-label="後ろへ移動" @click="sel && shiftOrder(d, sel, 1)"><Icon :d="SI.right" /></button></div></div>
    <button class="chip u-w100 u-mt12" @click="sel && hideSelected(d, sel)"><Icon :d="SI.hide" :size="18" />このボードから外す</button>
    <p class="cap u-m-t8 u-tc">外したウィジェットは「ウィジェットを追加」からいつでも戻せます。</p>
    <NotifyOpenNote v-if="notifies && sel" :id="sel" />
  </aside>
</template>

<style scoped>
.ws-size { padding-top: 10px; }
.ws-fval { width: 20px; }
.ws-bulk { min-height: 76px; padding: 8px 12px; resize: vertical; }
.ws-bulk-note { margin: 4px 0 0; }
</style>
