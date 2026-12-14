<script setup lang="ts">
/** ウィジェット一覧 (ボードとウィジェット, prototype markup Main.dc.html 1874–1891). */
import { computed } from 'vue';
import { useDash } from '../../context';
import { addBoardAndGo, currentBoard, currentBoardId, deleteBoard, flashOn, setVeil } from '../../store/sheets';
import { IC } from '../../parts/icons';
import Icon from '../../parts/LineIcon.vue';
import { SI } from './sheetIcons';
import { unreadOf } from '../../store/overlays';

defineProps<{ dock: string }>();
const d = useDash();


const boards = computed(() => {
  const L = d.layout.value;
  const cur = currentBoard(d);
  const out = d.g.groups.map((gr, gi) => ({ id: gr.id, n: gr.n, cur: gi === cur, first: L.first[gi] ?? 0, items: [] as { id: string; n: string; page: number }[] }));
  for (const id of d.g.order) {
    const q = L.pos[id];
    const b = q ? out[q.gi] : undefined;
    if (!q || !b) continue;
    b.items.push({ id, n: d.nameOf(id), page: q.page });
  }
  return out;
});
function goTo(id: string, page: number): void {
  d.ui.panel = 'none';
  d.go(page);
  flashOn(d, id);
}
</script>

<template>
  <aside class="sheet" :class="[dock, d.ui.panel === 'index' ? 'open' : '']" aria-label="ウィジェット一覧">
    <div class="sh"><span class="st">ボードとウィジェット</span><button class="nb u-mla" :class="d.g.gs.veil ? 'on' : ''" aria-label="中身を隠す" :aria-pressed="d.g.gs.veil ? 'true' : 'false'" @click="setVeil(d, !d.g.gs.veil)"><Icon :d="IC.eyeOff" /></button><button class="nb" aria-label="閉じる" @click="d.closePanel()"><Icon :d="IC.close" /></button></div>
    <div v-for="pg in boards" :key="pg.id" class="u-mt6">
      <div class="u-flex u-ac u-jb idx-pager">
        <button class="pgn" :class="pg.cur ? 'cur' : ''" @click="d.go(pg.first)">{{ pg.n }}</button>
        <button v-if="d.g.groups.length > 1" class="nb" aria-label="このボードを削除" @click="deleteBoard(d, pg.id)"><Icon :d="SI.trash" :size="18" /></button>
      </div>
      <div class="u-flex u-wrap u-g6">
        <button v-for="pw in pg.items" :key="pw.id" class="chip sm on" @click="goTo(pw.id, pw.page)">{{ pw.n }}<template v-if="unreadOf(d, pw.id) > 0"><span class="bdg st" aria-hidden="true">{{ unreadOf(d, pw.id) }}</span><span class="vh">、未読{{ unreadOf(d, pw.id) }}件</span></template></button>
      </div>
    </div>
    <div class="u-grid u-cols2 u-g6 idx-foot">
      <button class="chip pri" @click="d.openPanel('add', { addFrom: 'index', tgt: currentBoardId(d), sel: null })"><Icon :d="IC.plus" :size="18" />ウィジェットを追加</button>
      <button class="chip" @click="addBoardAndGo(d)"><Icon :d="IC.addBoard" :size="18" />ボードを追加</button>
    </div>
  </aside>
</template>

<style scoped>
.idx-pager { margin-right: -10px; }
.idx-foot { margin-top: 16px; }
</style>
