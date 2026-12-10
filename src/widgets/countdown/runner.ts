/**
 * カウントダウンの当日の知らせ（登録の `run: 'watch'`、利用者の決定 2026-11-29、p2a-followup.md 7章）. Dashboard の実行管理
 * （`src/app/runtime/runtime.ts`）が配置ごとに1回 `start` を呼び、Dashboard が動いている間は、未配置でも・部品を描いて
 * いなくても見張る（見本: アラームの runner.ts）。
 *
 * - 期限は対象の日付の始まり（ローカルの 0:00）。timer は1本（`Scheduler`。1秒ごとに数えない）。
 * - 期限を過ぎてから開いた・timer が遅れたときは、呼ばれた時刻で判定する: **その日のうち（翌日の 0:00 より前）なら1回だけ**
 *   知らせ、日付が過ぎていたら知らせない。過去の日付には期限を作らない。
 * - 同じ日付は二度知らせない（知らせた日付を記録 `data.told` に保存し、期限を作り直さない。通知の key も
 *   `countdown:<配置ID>:<日付>`）。保存するので、その日に Dashboard を開き直しても知らせない（利用者の決定 2026-11-30「当日一回」、
 *   `data.ts`）。保存するのは**実際に知らせたとき**（`ctx.fire` の `told`）。担当でないタブが判定しただけでは保存しない
 *   （このタブのメモリだけ。レビュー 2026-12-08 #33: どのタブも知らせずに閉じると、その日に開き直しても知らせなかった）。
 * - 設定（日付・名前・「当日に通知」）が変わったら、すぐ予定を立て直す。「当日に通知」がオフなら期限を消す（timer を放す）。
 * - 許可のお願い: 設定パネルでこの配置の日付を変えた・「当日に通知」をオンにした（明示の操作）とき、通知の許否がまだなら
 *   共通の許可のお願いを出す（`askNotify`。部品の中には操作が無いため）。読み込み・元に戻すなど、パネルの外の変更では出さない。
 * - 知らせるのは担当のタブだけ（P3a の Web Locks、`ctx.fire`）。担当でないタブが判定した日は、その日のうちに担当になれば知らせる。
 *   どのタブが知らせても、同じ日付は一度だけ（`fired.ts`）。知らせは共通の通知（伏せ方・出し分けはそちら）。
 *   待っている間に「当日に通知」をオフにした・日付を変えた（まだ知らせていない）ときは、その日の判定を取り消す。同じ日のうちに
 *   オンに戻す・日付を戻すと、もう一度判定して1回知らせる（レビュー 2026-12-10 #33）。
 */
import { watch } from 'vue';
import type { Runner } from '../../app/runtime/runtime';
import { askNotify, notifyOn } from '../../app/runtime/notify';
import { settingsOpen } from '../../app/store/sheets';
import { COUNTDOWN_ASK, countdownDay, countdownMsg } from './countdown';
import type { CountdownData } from './data';

export const countdownRunner: Runner = {
  start(ctx) {
    const { d, id } = ctx;
    const date = (): string => String(d.cfgOf(id, 'date') ?? '');
    const label = (): string => String(d.cfgOf(id, 'label') ?? '');
    const on = (): boolean => notifyOn(d, id);
    /** The date already told (saved in the record, so a reopen on the same day does not tell again). */
    const told = (): string => d.dataOf<CountdownData | undefined>(id)?.told ?? '';
    /**
     * The date judged in this tab (told here, or waiting for the charge): not judged twice. Only in memory: the record says
     * told only once a tab has told it (review 2026-12-08 #33). Let go when the day is turned off or the date moves before
     * it is told (review 2026-12-10 #33).
     */
    let judged = '';

    const plan = (): void => {
      const dt = date();
      // A day judged but not told, then turned off or moved to another date: its waiting firing is dropped (`still`), so it
      // is judged again when turned back on, or moved back, on the same day (review 2026-12-10 #33). A told day stays told.
      if (judged && judged !== told() && (!on() || judged !== dt)) judged = '';
      const day = countdownDay(dt);
      if (!on() || !day || told() === dt || judged === dt || d.now() >= day.end) { ctx.cancel(); return; }
      // A start already passed (opened on the day) is called at once by the scheduler.
      ctx.at(day.start, (now) => { tell(dt, now); });
    };
    function tell(dt: string, now: number): void {
      const day = countdownDay(dt);
      // Settings changed since (the watch re-planned already), or the clock was moved back before the day.
      if (!day || dt !== date() || !on() || now < day.start) { plan(); return; }
      if (now >= day.end) return;
      judged = dt;
      ctx.fire('countdown', countdownMsg(id, label(), dt), day.end, {
        // Still on, for the same date (review 2026-12-06 #33), with the name as it is then (review 2026-12-08 #33).
        still: () => on() && date() === dt,
        msg: () => countdownMsg(id, label(), dt),
        told: () => { d.setData<CountdownData>(id, { told: dt }); },
      });
    }
    watch(() => [date(), label(), on()] as const, (cur, prev) => {
      const explicit = prev !== undefined && settingsOpen(d) && d.ui.sel === id;
      if (explicit && cur[2] && (cur[0] !== prev[0] || !prev[2])) askNotify(d, id, COUNTDOWN_ASK);
      plan();
    }, { immediate: true, flush: 'sync' });
  },
};
