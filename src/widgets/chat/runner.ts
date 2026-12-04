/**
 * AIチャットの「会話を保存」の見張り（レビュー 2026-12-04 #29）. Dashboard の実行管理が配置ごとに `start` を呼び、Dashboard が
 * 動いている間は部品を描いていなくても見張る（見本: カウントダウンの runner.ts）。
 *
 * - オフになったら（設定シート・読み込み・元に戻す・別のタブ、どこからでも）保存した会話を空にする。まだ読んでいなければ読んでから
 *   空にする（この画面の中の会話は再読み込みまで残る。仕様書 8章）。起動したときにオフで会話が残っていても空にする。
 * - オンに戻ったら、この画面の中にある会話を書く。
 * - 起動したときにオンなら何も読まない（会話の記録は、部品が開いたときに読む）。
 * - 設定シートでオフにするときの確かめ（「保存済みの会話（N件）を消します」、利用者の決定 U6）は `keepOffConfirm`（status.ts）。
 */
import { watch } from 'vue';
import type { Runner } from '../../app/runtime/runtime';
import { keepOf, syncKeep } from './status';

export const chatRunner: Runner = {
  start({ d, id }) {
    watch(() => keepOf(d, id), (keep, was) => {
      if (keep !== was) syncKeep(d, id);
    }, { immediate: true, flush: 'sync' });
  },
};
