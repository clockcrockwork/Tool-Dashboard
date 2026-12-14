<script setup lang="ts">
/**
 * 「見本で試す」（プロトタイプ専用、実装ガイド 付録「確認用の機能（本実装に入れない）」）. 部品は開発用のビルドでだけ読み込む
 * （`ImgconvWidget.vue` の `import.meta.env.DEV ? defineAsyncComponent(…) : null`）ので、本番のビルドには文言も処理も入らない。
 */
import { useDash } from '../../app/context';
import { imgSample } from './status';

const props = defineProps<{ id: string }>();
const d = useDash();
</script>

<template>
  <button class="chip sm ic-sample" @click="imgSample(d, props.id)">見本で試す</button>
</template>

<style scoped>
.ic-sample { align-self: center; min-height: 36px; }
</style>
