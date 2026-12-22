<script setup lang="ts">
/**
 * 端末をつなぐ（P4g。prototype markup Main.dc.html 1714–1749、仕様書 9章「ペアリングと端末の管理」）.
 * 並びはプロトタイプのまま: この端末の名前、自分の端末を追加（この端末に表示／コードを入力）、自分の端末、近くの端末、受け取り方。
 * 状態とつながりは `src/widgets/share/net/hub.ts`。シートを開いて「この端末に表示」のときだけコードを作って中継の部屋で待ち、
 * 閉じたらやめる。近くの端末（同じネットワーク・LocalSend）は P4g では作っていない（docs/lgd/deferred.md）。
 */
import { computed, onUnmounted, watch } from 'vue';
import { useDash } from '../../context';
import { DEVICE_ICONS } from '../../store/sheets';
import { IC } from '../../parts/icons';
import Icon from '../../parts/LineIcon.vue';
import FieldRow from '../../parts/FieldRow.vue';
import SegChoice from '../../parts/SegChoice.vue';
import { SAS_EMOJI } from '../../../widgets/share/net/crypto';
import { askUnpair, pairLink, peerStatus, qrOf } from '../../../widgets/share/net/devices';
import { netUsable, pairDiffer, pairSame, pairStart, pairStop, setShareConf, shareNet } from '../../../widgets/share/net/hub';
import { PAIR_MS, PAIR_TEXT } from '../../../widgets/share/net/pairing';
import { NAME_MAX, relayBase } from '../../../widgets/share/net/store';

defineProps<{ dock: string }>();
const d = useDash();
const net = shareNet(d);
const pair = computed(() => net.pair);

const PAIR_MODES = [['show', 'この端末に表示'], ['enter', 'コードを入力']] as const;
const RECV = [[true, '自動で受け取る'], [false, '毎回確認']] as const;
/** 開いている間だけ時刻を読む（閉じたシートは毎秒描き直さない、#30）. 「N分前」は分の単位. */
const open = computed(() => d.ui.panel === 'devices');
const sec = computed(() => (open.value ? d.ui.t : 0));
const minute = computed<number>(old => (open.value ? (old !== undefined && Math.floor(old / 60000) === Math.floor(d.ui.t / 60000) ? old : d.ui.t) : (old ?? 0)));
const usable = computed(() => netUsable(d) && !!relayBase(net.conf.relay));
const relayBad = computed(() => !!net.conf.relay.trim() && !relayBase(net.conf.relay));

const showing = computed(() => pair.value.mode === 'show' && pair.value.st === 'wait');
const leftSec = computed(() => Math.max(0, Math.ceil((pair.value.at + PAIR_MS - sec.value) / 1000)));
const codeShow = computed(() => (showing.value ? pair.value.code.slice(0, 3) + ' ' + pair.value.code.slice(3) : pair.value.mode === 'show' && pair.value.msg === PAIR_TEXT.expired ? PAIR_TEXT.expired : '--- ---'));
const left = computed(() => (leftSec.value ? String(Math.floor(leftSec.value / 60)) + ':' + String(leftSec.value % 60).padStart(2, '0') : '0:00'));
const qr = computed(() => (showing.value ? qrOf(pairLink(window.location.href, pair.value.code, relayBase(net.conf.relay) ?? '')) : null));
const sas = computed(() => pair.value.sas.map(i => SAS_EMOJI[i] ?? ['?', '?']));
const checking = computed(() => pair.value.st === 'sas' || pair.value.st === 'mine');
const paired = computed(() => net.peers.map(x => ({ ...x, d: DEVICE_ICONS[x.type], st: peerStatus(x, minute.value) })));
const val = (e: Event): string => (e.target as HTMLInputElement).value;

/** 「この端末に表示」: a new code while the sheet is open (and the relay is usable); stopped when it closes. */
function showCode(): void {
  if (usable.value) pairStart(d, 'show');
  else { pairStop(d); Object.assign(net.pair, { mode: 'show', st: 'off', msg: '' }); }
}
function setMode(m: 'show' | 'enter'): void {
  if (m === 'show') { showCode(); return; }
  pairStop(d);
  Object.assign(net.pair, { mode: 'enter', st: 'off', code: '', sas: [], msg: '' });
}
function onCode(e: Event): void {
  const v = val(e).replace(/\D/g, '').slice(0, 6);
  (e.target as HTMLInputElement).value = v;
  net.pair.code = v;
  if (v.length === 6 && usable.value) pairStart(d, 'enter', v);
  else if (v.length === 6) net.pair.msg = PAIR_TEXT.noRelay;
  else if (pair.value.st !== 'off') { pairStop(d); Object.assign(net.pair, { mode: 'enter', st: 'off', msg: '' }); }
}
function setRelay(v: string): void {
  setShareConf(d, { relay: v.trim() });
  if (open.value && pair.value.mode === 'show' && pair.value.st !== 'sas' && pair.value.st !== 'mine') showCode();
}
function setName(v: string): void {
  if (v.trim()) setShareConf(d, { name: v.slice(0, NAME_MAX) });
}

watch(open, (o) => {
  if (o && pair.value.mode === 'show' && pair.value.st !== 'sas' && pair.value.st !== 'mine') showCode();
  if (!o) pairStop(d);
}, { immediate: true });
// The code ran out (or failed): a new one only by pressing 「この端末に表示」 again.
onUnmounted(() => { pairStop(d); });
</script>

<template>
  <aside class="sheet" :class="[dock, d.ui.panel === 'devices' ? 'open' : '']" aria-label="端末をつなぐ">
    <div class="sh"><button v-if="d.ui.devFrom === 'global'" class="bk" @click="d.back()"><Icon :d="IC.back" />設定</button><span class="st">端末をつなぐ</span><button class="nb" aria-label="閉じる" @click="d.closePanel()"><Icon :d="IC.close" /></button></div>
    <FieldRow label="この端末の名前"><input class="inp" aria-label="この端末の名前" :maxlength="NAME_MAX" :value="net.conf.name" @change="setName(val($event))" @keydown.stop></FieldRow>
    <div class="sl">自分の端末を追加</div>
    <SegChoice :options="PAIR_MODES" :model-value="pair.mode" label="追加のしかた" class="u-grid u-cols2" @update:model-value="setMode" />
    <div v-if="checking" class="sas" role="group" aria-label="確認の絵文字">
      <p class="cap u-tc u-m0">「{{ pair.other }}」にも同じ絵文字が同じ順に出ていれば「同じ」を押してください。相手の端末が手元に無いときは「違う」を押してください。</p>
      <div class="sas-row" role="img" :aria-label="'確認の絵文字 ' + sas.map(x => x[1]).join('、')"><span v-for="(e, i) in sas" :key="i" class="sas-e" :title="e[1]" aria-hidden="true">{{ e[0] }}</span></div>
      <div class="u-grid u-cols2 u-g8">
        <button class="chip" @click="pairDiffer(d)">違う</button>
        <button class="chip pri" :disabled="pair.st === 'mine'" @click="pairSame(d)">{{ pair.st === 'mine' ? '相手を待っています…' : '同じ' }}</button>
      </div>
    </div>
    <template v-else-if="pair.mode === 'show'">
      <div class="qrb">
        <svg v-if="qr" role="img" aria-label="ペアリング用のQRコード" :viewBox="'0 0 ' + qr.size + ' ' + qr.size" shape-rendering="crispEdges" class="u-w100 u-h100"><path :d="qr.d" fill="currentColor" /></svg>
        <p v-else class="cap u-tc u-m0 dev-qr-empty">{{ usable ? (pair.st === 'fail' ? pair.msg : 'コードを作っています…') : PAIR_TEXT.noRelay }}</p>
      </div>
      <div class="pcode num" :aria-label="showing ? 'ペアリングコード ' + pair.code : 'ペアリングコードはまだありません'">{{ codeShow }}</div>
      <p v-if="showing" class="cap u-tc u-m0">相手の端末で読み取るか、コードを入力してください。残り {{ left }}</p>
      <p v-else-if="pair.st === 'done' || pair.st === 'fail'" class="cap u-tc u-m0"><button class="chip" @click="showCode">新しいコードを出す</button></p>
      <p v-else class="cap u-tc u-m0">相手の端末で読み取るか、コードを入力してください。</p>
    </template>
    <template v-else>
      <input class="inp num u-w100 u-fs-2xl u-tc dev-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-label="6桁のコード" placeholder="6桁のコード" :value="pair.code" @input="onCode" @keydown.stop>
      <p class="cap u-m-t8" role="status">もう一方の端末で「この端末に表示」を開き、出ているコードを入れてください。{{ pair.st === 'done' ? 'つながりました。' : pair.msg }}</p>
    </template>
    <div class="sl">自分の端末</div>
    <div class="dev-list">
      <div v-for="dv in paired" :key="dv.id" class="drow"><Icon :d="dv.d" class="u-mut" /><div class="cn"><b>{{ dv.n }}</b><span class="ctag"><span class="pdot" :class="dv.on ? 'on' : ''" aria-hidden="true" />{{ dv.st }}</span></div><button class="chip u-fs-m u-bgnone dev-unpair" @click="askUnpair(d, dv.id)">解除</button></div>
      <p v-if="!paired.length" class="cap u-m-y8">まだありません。上の方法で追加すると、別のネットワークにいても届きます。</p>
    </div>
    <div class="sl">近くの端末</div>
    <div class="dev-near">
      <p class="cap u-m-y8">同じネットワークの端末（LocalSend・ブラウザ）を探す機能は準備中です。自分の端末は上の方法で追加してください。</p>
    </div>
    <div class="sl">受け取り方</div>
    <FieldRow label="自分の端末から"><SegChoice :options="RECV" :model-value="net.conf.recvAuto" label="自分の端末からの受け取り方" @update:model-value="v => setShareConf(d, { recvAuto: v })" /></FieldRow>
    <FieldRow label="中継サーバー"><input class="inp u-w100 dev-relay" type="url" aria-label="中継サーバーのURL" placeholder="https://lgd-relay.example.workers.dev" :value="net.conf.relay" @change="setRelay(val($event))" @keydown.stop></FieldRow>
    <p v-if="relayBad" class="cap u-m-t8 dev-bad" role="alert">使えないURLです。https で始まるURLを入れてください（この端末の中継だけ http://localhost も使えます）。</p>
    <p class="cap u-m-t8">送る内容は端末どうしで暗号化します。中継サーバーは中身を読めず、相手が閉じている間だけ最大24時間預かります。アカウントは不要です。中継サーバーの立て方は relay/README.md にあります。</p>
  </aside>
</template>

<style scoped>
.dev-code { margin-top: 10px; letter-spacing: .3em; }
.dev-unpair { min-height: 38px; padding: 0 12px; }
/* The QR box is white in both themes (prototype `.qrb`): its black text, not the theme's muted color. */
.dev-qr-empty { padding: 0 12px; color: inherit; opacity: .62; }
.dev-bad { color: var(--bad); }
.sas { display: flex; flex-direction: column; gap: 12px; padding: 12px 0; }
.sas-row { display: flex; justify-content: center; gap: 14px; font-size: 40px; line-height: 1.2; }
</style>
