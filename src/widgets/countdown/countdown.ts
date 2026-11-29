/**
 * カウントダウンの計算 (prototype `cdp`, `cdN`, `cdDays` in `renderVals()`) と、当日の知らせ（利用者の決定 2026-11-29、
 * p2a-followup.md 7章。プロトタイプには無い）の期限と文。知らせの見張りは runner.ts。
 */
import type { NotifyMsg } from '../../app/runtime/notify';
import type { AskCopy } from '../../app/runtime/permission';

/** The permission request (shown by the frame through the shared notification) after an explicit operation in the settings. */
export const COUNTDOWN_ASK: AskCopy = { title: '当日に通知しますか？', text: 'このタブを見ていないときも、カウントダウンの日になったことを知らせます。' };

/** Local midnight of `YYYY-MM-DD` (the `dt` setting), or NaN when it cannot be read. */
function dayStart(date: string): number {
  const p = date.split('-').map(Number);
  return new Date(p[0] ?? NaN, (p[1] ?? NaN) - 1, p[2] ?? NaN).getTime();
}

/**
 * Days from today (local) to `date` (`YYYY-MM-DD`, the `dt` setting): 「–」 when it cannot be read, 0 on and after the day.
 * Counted between local midnights, so summer-time shifts do not change the result.
 */
export function countdownDays(date: string, now: Date): string {
  const target = dayStart(date);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const n = Math.ceil((target - today) / 864e5);
  return Number.isNaN(n) ? '–' : String(Math.max(0, n));
}

/**
 * The day of `date` as local times: from its 0:00 (the deadline of the notice) to the next day's 0:00 (after which it is not
 * told any more). Null for anything but a real `YYYY-MM-DD` date (the same dates the settings accept).
 */
export function countdownDay(date: string): { start: number; end: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]) - 1, da = Number(m[3]);
  const s = new Date(y, mo, da);
  if (s.getFullYear() !== y || s.getMonth() !== mo || s.getDate() !== da) return null;
  return { start: s.getTime(), end: new Date(y, mo, da + 1).getTime() };
}

/**
 * The notice of the day (the shared notification hides it while the placement is hidden in public): 「「年末まで」の日に
 * なりました」, or 「カウントダウンの日になりました」 without a name. One per placement and date (`key`).
 */
export function countdownMsg(id: string, label: string, date: string): NotifyMsg {
  const name = label.trim();
  const text = name ? '「' + name + '」の日になりました' : 'カウントダウンの日になりました';
  const p = date.split('-').map(Number);
  const md = String(p[1] ?? '') + '月' + String(p[2] ?? '') + '日';
  return { key: 'countdown:' + id + ':' + date, text, title: 'カウントダウン', body: text + '（' + md + '）', kind: 'info' };
}
