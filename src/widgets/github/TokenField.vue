<script setup lang="ts">
/**
 * GitHub のトークンの欄（P4c、ウィジェットの設定で「データ」が GitHub のとき）. 入れたトークンは `token.ts`（この端末にだけ
 * 置く。設定・書き出しには入らない）。保存したトークンは画面に書き戻さない（保存済みかどうかだけを出す）.
 */
import { computed, ref } from 'vue';
import { clearToken, githubToken, saveToken } from './token';
import { tokenOk } from './github';

const props = defineProps<{ fid: string }>();
const draft = ref('');
const touched = ref(false);
const bad = computed(() => touched.value && draft.value.trim() !== '' && !tokenOk(draft.value));
const desc = computed(() => (bad.value ? props.fid + '-e' : props.fid + '-h'));
function save(): void {
  touched.value = true;
  if (!tokenOk(draft.value)) return;
  saveToken(draft.value);
  draft.value = '';
  touched.value = false;
}
</script>

<template>
  <div class="fld2">
    <label :for="fid">トークン（任意）</label>
    <div class="u-flex u-ac u-g6">
      <input :id="fid" v-model="draft" class="inp u-f1 u-minw0" :class="bad ? 'err' : ''" type="password" autocomplete="off" spellcheck="false" :placeholder="githubToken.has ? '保存済み（入れると置き換えます）' : 'github_pat_…'" :aria-invalid="bad ? 'true' : 'false'" :aria-describedby="desc" @blur="touched = true" @keydown.enter.prevent="save" @keydown.stop>
      <button class="chip sm" :disabled="!tokenOk(draft)" @click="save">保存</button>
      <button v-if="githubToken.has" class="chip sm" @click="clearToken()">消す</button>
    </div>
    <span v-if="bad" :id="fid + '-e'" class="ferr">トークンの形ではありません（英数字と「_」）</span>
    <span v-else :id="fid + '-h'" class="cap">この端末にだけ保存し、書き出しには入りません。GitHub の API にだけ送ります。公開のリポジトリなら無くても取れます（1時間に60回まで）。読むだけの権限で足ります。</span>
  </div>
</template>
