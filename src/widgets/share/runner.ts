/**
 * 受け渡しの見張り（登録の `run: 'watch'`）. Dashboard が動いている間、未配置でも部品を描いていなくても、配置ごとに1回動く。
 *
 * - 一覧（非同期の記録の保存先）を起動のときに読み、**未読の件数**を `d.ui.unread`（一覧のボタンのバッジ・一覧のシート・タブ名の「(N)」）に、
 *   **知らせの帯**（`d.ui.rcv`）を一覧と「見えているか」から出す（利用者の決定 2026-11-30。再読み込みの前から残っている未読も、受け渡しを
 *   開く前に知らせる）。件数だけで中身は出さないので、人前では隠している間も件数は出る（帯は共通の枠が伏せずに出す。中身の文は
 *   `noticeOf` が作り、帯は `noticeQuiet` の間は出ない）。
 * - 受信（P4g）: 中継へのつながり（`net/hub.ts`）をここで始める。担当のタブ（Web Locks の `share`）だけがつなぎ、届いたものを
 *   一覧へ入れる（`deliver`）。相手が解除したら、その旨を知らせる。
 * - 止まったら（並びから消えた・Dashboard を止めた）件数を消す。
 */
import { onScopeDispose, watch } from 'vue';
import type { Runner } from '../../app/runtime/runtime';
import { setUnread } from '../../app/store/overlays';
import { isShown } from '../../app/store/visibility';
import { unreadCount } from './share';
import { deliver, refreshNotice, shareRec } from './status';
import { startShareNet } from './net/hub';

export const shareRunner: Runner = {
  start: (ctx) => {
    const { d, id } = ctx;
    const slot = shareRec.ensure(d, id);
    watch(() => (slot.loading ? 0 : unreadCount(slot.value.items)), (n) => { setUnread(d, id, n); }, { immediate: true, flush: 'sync' });
    watch(() => [slot.loading, slot.value.items, isShown(d, id)] as const, ([loading]) => {
      if (!loading) refreshNotice(d, id);
    }, { immediate: true, flush: 'sync' });
    onScopeDispose(() => { setUnread(d, id, 0); });
    const stopNet = startShareNet(d, () => ctx.owns('share'), ctx.onOwner, (it, dev, via) => { void deliver(d, id, { ...it, dev, via }); }, (name) => {
      d.toast('「' + name + '」との接続が相手の端末で解除されました', 'info');
    });
    onScopeDispose(stopNet);
  },
};
