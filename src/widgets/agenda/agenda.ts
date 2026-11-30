/**
 * 予定の表示 (prototype `events`, `whenText`, `evCol`, `none.agenda` in `renderVals()`): 日時順の行。日付は今日・明日、
 * それより先（と前）は「11.25」、時刻があれば「 14:00」を添える。色の印は記録の色（a1・a2・n）。
 * 通知（設定「通知」）の期限と文もここで計算する（見張りは runner.ts）。
 */
import type { AgendaEvent, EventColor } from './data';
import { dayStart, fm } from '../shared/time';
import type { AskCopy } from '../../app/runtime/permission';

export const EVENT_COLOR: Readonly<Record<EventColor, string>> = { a1: 'var(--a1)', a2: 'var(--a2)', n: 'var(--fill2)' };

export type EventRow = { id: number; w: string; n: string; c: string };

/** 「今日 14:00」「明日」「11.25 19:00」 (`day0`: start of today). */
export function whenText(ts: number, hasTime: boolean, day0: number): string {
  const dd = Math.round((dayStart(ts) - day0) / 864e5);
  const d = new Date(ts);
  const day = dd === 0 ? '今日' : dd === 1 ? '明日' : String(d.getMonth() + 1) + '.' + String(d.getDate());
  return day + (hasTime ? ' ' + fm(ts) : '');
}

/** Rows in date order (the record keeps the order of addition). */
export function eventRows(events: readonly AgendaEvent[], now: number): EventRow[] {
  const day0 = dayStart(now);
  return [...events].sort((a, b) => a.ts - b.ts).map(ev => ({ id: ev.id, w: whenText(ev.ts, ev.hasTime, day0), n: ev.n, c: EVENT_COLOR[ev.c] }));
}

export const AGENDA_EMPTY = '予定はありません。メモに日時を書くと、ここへの追加を提案します';

// ---------- 通知（利用者の決定 2026-11-29。登録の `run: 'watch'`、runner.ts） ----------

/** 設定「通知」の選択肢（5個以上なので設定パネルでは選択メニュー）。既定は「1時間前」（下の `AGENDA_LEAD_DEFAULT`。利用者の決定 2026-11-30）. */
export const AGENDA_LEADS = ['しない', '開始時', '10分前', '30分前', '1時間前', '3時間前', '1日前'] as const;
export type AgendaLead = (typeof AGENDA_LEADS)[number];
/**
 * 既定は「しない」。予定は最初から見本の予定（プロトタイプ `events`）を持ち、未配置でも見張るので、既定でオンにすると置いてもいない
 * 予定の見本（「14:00 レビュー」）を知らせてしまう。通知は設定で選んだときに始め、そのときに許可のお願いを出す.
 */
export const AGENDA_LEAD_DEFAULT: AgendaLead = '1時間前';
const LEAD_MIN: Readonly<Record<AgendaLead, number | null>> = {
  'しない': null, '開始時': 0, '10分前': 10, '30分前': 30, '1時間前': 60, '3時間前': 180, '1日前': 1440,
};
/** How long before the start to notify, in ms; null: 「しない」 (or an unknown value). */
export function leadMs(v: unknown): number | null {
  const m = AGENDA_LEADS.find(x => x === v);
  const n = m ? LEAD_MIN[m] : null;
  return n === null ? null : n * 60_000;
}

/** 終日の予定は、その日の 9:00 を開始とみなして知らせる（「1日前」なら前の日の 9:00）. */
export const ALL_DAY_HOUR = 9;
/** The start an event is notified from: its time, or 9:00 of its day for an all-day event. */
export function eventStart(ev: Readonly<Pick<AgendaEvent, 'ts' | 'hasTime'>>): number {
  if (ev.hasTime) return ev.ts;
  const d = new Date(dayStart(ev.ts));
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), ALL_DAY_HOUR).getTime();
}
/** A notice whose time passed by this much or more is not sent (sleep, a tab held in the background, a reload). */
export const AGENDA_LATE_MS = 60_000;

/** One notice: an event and the time it is due (start − lead). */
export type AgendaNotice = Readonly<{ ev: AgendaEvent; at: number; key: string }>;

/** The notice of each event under `lead` (empty for 「しない」). The key is per placement, event and due time. */
export function agendaNotices(id: string, events: readonly AgendaEvent[], lead: number | null): AgendaNotice[] {
  if (lead === null) return [];
  return events.map(ev => {
    const at = eventStart(ev) - lead;
    return { ev, at, key: 'agenda:' + id + ':' + String(ev.id) + ':' + String(at) };
  });
}

/** Notices due now: due at or before `now`, not later than `AGENDA_LATE_MS` ago, and not sent yet. Earliest first. */
export function agendaDue(notices: readonly AgendaNotice[], sent: ReadonlySet<string>, now: number): AgendaNotice[] {
  return notices.filter(n => n.at <= now && now - n.at < AGENDA_LATE_MS && !sent.has(n.key)).sort((a, b) => a.at - b.at);
}

/** The next time to look (the earliest notice not sent and not too late), or null when there is none. */
export function nextAgendaAt(notices: readonly AgendaNotice[], sent: ReadonlySet<string>, now: number): number | null {
  let next: number | null = null;
  for (const n of notices) {
    if (sent.has(n.key) || now - n.at >= AGENDA_LATE_MS) continue;
    if (next === null || n.at < next) next = n.at;
  }
  return next;
}

/** 「14:00 レビュー」 (today), 「明日 10:00 定例」, 「今日 休み」 (all day), 「11.25 休み」. */
export function agendaNoticeText(ev: Readonly<Pick<AgendaEvent, 'ts' | 'hasTime' | 'n'>>, now: number): string {
  const w = whenText(ev.ts, ev.hasTime, dayStart(now));
  return (ev.hasTime && w.startsWith('今日 ') ? w.slice(3) : w) + ' ' + ev.n;
}

/** 許可のお願いの文（設定「通知」を「しない」以外にしたとき）. */
export const AGENDA_ASK: AskCopy = { title: '予定の前に通知しますか？', text: 'このタブを見ていないときも、予定の時刻が近づいたことを知らせます。' };
