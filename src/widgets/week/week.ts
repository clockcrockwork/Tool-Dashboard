/**
 * 週間カレンダーの計算 (prototype `week` in `renderVals()`): 今日を含む1週間（週の始まりは設定）、今日の印、日本の祝日
 * （`--hol`・下線・読み上げで祝日名）。
 * 点はその日の予定の件数（利用者の決定 2026-11-29。予定の記録から数える）: 0件は点なし、1〜3件は件数の点、4件以上は3つ。
 * 見た目はプロトタイプの点（`dotSrc` の「•」の並び）のまま。
 */
import { jpHoliday } from '../month/holiday';
import { DOWS } from '../month/month';
import type { AgendaEvent } from '../agenda/data';

export type WeekDay = { dow: string; d: number; cls: string; dots: string; hol: boolean; hn: string };

/** Dots shown at most (4 or more events show 3). */
export const WEEK_DOTS_MAX = 3;
const DOT = '•';

/** Events per day, keyed by the local date `y-m-d` (month 0-based). */
function countByDay(events: readonly Pick<AgendaEvent, 'ts'>[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const ev of events) {
    const t = new Date(ev.ts);
    const k = String(t.getFullYear()) + '-' + String(t.getMonth()) + '-' + String(t.getDate());
    out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
}

/** The dots for `n` events of a day. */
export function weekDots(n: number): string {
  return DOT.repeat(Math.max(0, Math.min(WEEK_DOTS_MAX, Math.floor(n))));
}

/** The 7 days of the week of `now`, starting on Sunday (`sun`) or Monday; dots count the 予定 events of each day. */
export function weekDays(now: Date, sun: boolean, events: readonly Pick<AgendaEvent, 'ts'>[] = []): WeekDay[] {
  const y = now.getFullYear(), m = now.getMonth(), today = now.getDate();
  const first = new Date(y, m, today - (sun ? now.getDay() : (now.getDay() + 6) % 7));
  const counts = countByDay(events);
  const out: WeekDay[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
    const hn = jpHoliday(d.getFullYear(), d.getMonth() + 1, d.getDate());
    const isToday = d.getFullYear() === y && d.getMonth() === m && d.getDate() === today;
    out.push({
      dow: DOWS[d.getDay()] ?? '',
      d: d.getDate(),
      cls: (isToday ? 'on' : '') + (hn ? ' hol' : ''),
      dots: weekDots(counts.get(String(d.getFullYear()) + '-' + String(d.getMonth()) + '-' + String(d.getDate())) ?? 0),
      hol: !!hn,
      hn: '、' + hn,
    });
  }
  return out;
}
