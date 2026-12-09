/**
 * 予定の通知の見張り（登録の `run: 'watch'`、利用者の決定 2026-11-29）. Dashboard の実行管理（`src/app/runtime/runtime.ts`）が
 * 配置ごとに1回 `start` を呼び、Dashboard が動いている間は、未配置でも・部品を描いていなくても見張る。
 *
 * - 設定「通知」（`lead`）が「しない」以外なら、予定の記録ごとに「開始 − タイミング」を期限にし、いちばん早いものに予定を立てる
 *   （timer は1本）。終日の予定はその日の 9:00 を開始とみなす（`eventStart`）。「しない」・予定が無いなら期限を消す（timer を放す）。
 * - 記録の追加・変更・削除と設定の変更で、すぐ予定を立て直す。
 * - 期限で呼ばれたら、そのときの時刻で判定する（`agendaDue`）: 1分より前に過ぎた期限は知らせない（スリープ・裏のタブ・再読み込み）。
 *   同じ予定・同じ期限は2度知らせない（知らせた key を覚える。通知の key も予定と期限ごと）。予定の時刻やタイミングを変えると
 *   期限が変わるので、新しい期限でもう一度知らせる。
 * - 文は「14:00 レビュー」（時刻と名前）。人前では隠すの伏せ方・出し分け・重複の防止は共通の通知（`notify.ts`）。
 * - 知らせるのは担当のタブだけ（P3a の Web Locks、`ctx.fire`）。担当でないタブが判定した分は、1分のうちに担当になれば知らせる。
 *   どのタブが知らせても、同じ予定・同じ期限は一度だけ（`fired.ts`。アプリではタブ間で共有し、再読み込みのあとも残る）。
 * - このタブで判定した key は覚える（`sent`。メモリだけ）。
 * - 既定は「1時間前」（利用者の決定 2026-11-30）。設定を「しない」以外のタイミングに変えたとき（明示の操作）は、許否がまだなら共通の
 *   許可のお願いを出す（`askAgendaNotify`。断っても画面の中のトーストで知らせる）。既定のまま開いただけでは出さない。
 */
import { watch } from 'vue';
import type { Runner } from '../../app/runtime/runtime';
import type { NotifyMsg } from '../../app/runtime/notify';
import { askPerm } from '../../app/runtime/permission';
import type { Dashboard } from '../../app/store/store';
import { AGENDA_ASK, AGENDA_LATE_MS, type AgendaNotice, agendaDue, agendaNoticeText, agendaNotices, leadMs, nextAgendaAt } from './agenda';
import { agendaEvents, type AgendaEvent } from './data';

/** Keys remembered as sent (oldest dropped first): far more than the 50 events can need. */
const SENT_MAX = 400;

/**
 * The notification request when a time is chosen for 「通知」 (an explicit change of the setting). 「通知しない」 on
 * the card puts the setting back to 「しない」; a refusal keeps it (the notices are shown inside the page only).
 */
export function askAgendaNotify(d: Dashboard, id: string): boolean {
  return askPerm(d, id, 'notify', { copy: AGENDA_ASK, alt: () => { d.setCfg(id, 'lead', 'しない'); } });
}

export const agendaRunner: Runner = {
  start(ctx) {
    const { d, id } = ctx;
    const lead = (): number | null => leadMs(d.cfgOf(id, 'lead'));
    const notices = (): AgendaNotice[] => agendaNotices(id, agendaEvents(d.dataOf(id)), lead());
    const sent = new Set<string>();

    const plan = (): void => {
      const at = nextAgendaAt(notices(), sent, d.now());
      if (at === null) ctx.cancel();
      else ctx.at(at, check);
    };
    function check(now: number): void {
      for (const n of agendaDue(notices(), sent, now)) {
        sent.add(n.key);
        if (sent.size > SENT_MAX) sent.delete(sent.values().next().value ?? '');
        const msgOf = (ev: AgendaEvent, t: number): NotifyMsg => {
          const text = agendaNoticeText(ev, t);
          return { key: n.key, text, title: '予定', body: text, kind: 'info', stay: true };
        };
        const cur = (): AgendaNotice | undefined => notices().find(x => x.key === n.key);
        ctx.fire('agenda', msgOf(n.ev, now), n.at + AGENDA_LATE_MS, {
          // The same notice (event, time and lead) is still there when a waiting firing is told (review 2026-12-06 #33),
          // and it is told with the event as it is then (a name changed meanwhile; review 2026-12-08 #33).
          still: () => !!cur(),
          msg: () => msgOf(cur()?.ev ?? n.ev, d.now()),
        });
      }
      plan();
    }
    const sig = (): string => String(lead()) + '|' + agendaEvents(d.dataOf(id)).map(e => [e.id, e.ts, e.hasTime ? 1 : 0, e.n].join(',')).join(';');
    watch(sig, () => { plan(); }, { immediate: true, flush: 'sync' });
    // Choosing a time for 「通知」 (a change of the setting; not at start, where the default 1時間前 asks nothing).
    watch(() => d.cfgOf(id, 'lead'), (v, old) => {
      if (v !== old && leadMs(v) !== null) askAgendaNotify(d, id);
    }, { flush: 'sync' });
  },
};
