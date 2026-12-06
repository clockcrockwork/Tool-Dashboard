/**
 * 予定の通知の見張り（runner.ts、利用者の決定 2026-11-29）. 部品を描かずに、アプリと同じ Dashboard（保存の watcher ＋ WIDGET_RUNNERS）を
 * fake timers で動かす: 期限（開始 − タイミング）、終日（その日の 9:00）、「しない」、1分より前に過ぎた期限、二度知らせない、
 * 記録・設定の変化での立て直し、未配置、人前では隠す、許可のお願い.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, watch } from 'vue';
import { memoryStore, type SectionStore } from '../../app/store/persist';
import { VEILED_TOAST, resetNotifyApi } from '../../app/runtime/notify';
import { permAskOf, permCover } from '../../app/runtime/permission';
import { runtimeOf } from '../../app/runtime/runtime';
import { fakeNotify, runDash, type RunDash } from '../../app/runtime/test-fixtures';
import { AGENDA_LATE_MS, AGENDA_LEADS, agendaDue, agendaNoticeText, agendaNotices, eventStart, leadMs, nextAgendaAt } from './agenda';
import { addEvent, initialAgenda, type AgendaData, type AgendaEvent } from './data';
import { REGISTRY } from '../../app/registry/registry';

const at = (h: number, m: number, s = 0, day = 19): number => new Date(2026, 10, day, h, m, s).getTime();
const MIN = 60_000;
const HOUR = 60 * MIN;

let r: RunDash | null = null;
function boot(now: number, lead?: string, store: SectionStore = memoryStore()): RunDash {
  vi.setSystemTime(now);
  r = runDash(store);
  // The default alarm (07:00 on) would add its own toasts.
  r.d.setData('alarm', { on: [false, false] });
  if (lead) r.d.setCfg('agenda', 'lead', lead);
  return r;
}
/** Every toast shown from now on (they fade after 3 s, so they are collected as they come). */
function toastLog(d: RunDash['d']): string[] {
  const seen = new Set<number>(d.ui.toasts.map(x => x.id));
  const log: string[] = [];
  effectScope(true).run(() => {
    watch(() => d.ui.toasts, (ts) => {
      for (const x of ts) if (!seen.has(x.id)) { seen.add(x.id); log.push(x.text); }
    }, { flush: 'sync' });
  });
  return log;
}
const deadline = (d: RunDash['d']): number | null => runtimeOf(d).sched.when('agenda|');
const ev = (id: number, ts: number, n: string, hasTime = true): AgendaEvent => ({ id, ts, hasTime, n, c: 'a1' });

beforeEach(() => { vi.useFakeTimers({ now: at(10, 24, 36) }); });
afterEach(() => { r?.stop(); r = null; vi.useRealTimers(); resetNotifyApi(); });

describe('予定の通知の計算', () => {
  it('タイミングの選択肢と ms（「しない」は null）', () => {
    expect(REGISTRY.agenda?.f).toEqual([{ k: 'lead', t: 'sg', l: '通知', o: [...AGENDA_LEADS], d: '1時間前' }]);
    expect(AGENDA_LEADS.map(leadMs)).toEqual([null, 0, 10 * MIN, 30 * MIN, HOUR, 3 * HOUR, 24 * HOUR]);
    expect(leadMs('2時間前')).toBeNull();
    expect(leadMs(undefined)).toBeNull();
  });
  it('終日の予定はその日の 9:00 を開始とみなす', () => {
    expect(eventStart({ ts: at(0, 0, 0, 25), hasTime: false })).toBe(at(9, 0, 0, 25));
    // 終日の ts がその日の途中でも、日付だけを見る
    expect(eventStart({ ts: at(15, 30, 0, 25), hasTime: false })).toBe(at(9, 0, 0, 25));
    expect(eventStart({ ts: at(14, 0), hasTime: true })).toBe(at(14, 0));
  });
  it('文は時刻と名前（今日は日付を付けない）', () => {
    const now = at(13, 0);
    expect(agendaNoticeText(ev(1, at(14, 0), 'レビュー'), now)).toBe('14:00 レビュー');
    expect(agendaNoticeText(ev(1, at(10, 0, 0, 20), '定例'), now)).toBe('明日 10:00 定例');
    expect(agendaNoticeText(ev(1, at(0, 0, 0, 19), '休み', false), now)).toBe('今日 休み');
    expect(agendaNoticeText(ev(1, at(0, 0, 0, 20), '休み', false), now)).toBe('明日 休み');
    expect(agendaNoticeText(ev(1, at(19, 0, 0, 22), '勉強会'), now)).toBe('11.22 19:00 勉強会');
  });
  it('期限・1分より前に過ぎたもの・知らせたものの扱い', () => {
    const ns = agendaNotices('agenda', [ev(1, at(14, 0), 'a'), ev(2, at(15, 0), 'b')], HOUR);
    expect(ns.map(n => [n.at, n.key])).toEqual([[at(13, 0), 'agenda:agenda:1:' + String(at(13, 0))], [at(14, 0), 'agenda:agenda:2:' + String(at(14, 0))]]);
    expect(agendaNotices('agenda', [ev(1, at(14, 0), 'a')], null)).toEqual([]);
    const none = new Set<string>();
    expect(nextAgendaAt(ns, none, at(12, 0))).toBe(at(13, 0));
    expect(agendaDue(ns, none, at(12, 59, 59))).toEqual([]);
    expect(agendaDue(ns, none, at(13, 0)).map(n => n.ev.id)).toEqual([1]);
    expect(agendaDue(ns, none, at(13, 0) + AGENDA_LATE_MS - 1).map(n => n.ev.id)).toEqual([1]);
    expect(agendaDue(ns, none, at(13, 0) + AGENDA_LATE_MS)).toEqual([]);
    expect(nextAgendaAt(ns, none, at(13, 0) + AGENDA_LATE_MS)).toBe(at(14, 0));
    expect(nextAgendaAt(ns, new Set([ns[0]?.key ?? '']), at(12, 0))).toBe(at(14, 0));
    expect(nextAgendaAt(ns, none, at(16, 0))).toBeNull();
  });
});

describe('予定の見張り（runner.ts）', () => {
  it('既定は「1時間前」（利用者の決定 2026-11-30）: 開いただけで許可のお願いは出さず、今日 14:00 の予定を 13:00 に1回知らせる', () => {
    fakeNotify('default');
    const { d } = boot(at(10, 24, 36));
    expect(d.cfgOf('agenda', 'lead')).toBe('1時間前');
    expect(runtimeOf(d).started()).toContain('agenda');
    expect(permAskOf(d, 'agenda')).toBeNull();
    expect(deadline(d)).toBe(at(13, 0));
    const log = toastLog(d);
    vi.advanceTimersByTime(at(13, 0) - at(10, 24, 36));
    expect(log.filter(t => t.includes('レビュー'))).toEqual(['14:00 レビュー']);
  });
  it('「しない」: 期限を持たず、時間が過ぎても知らせない', () => {
    fakeNotify('granted');
    const { d } = boot(at(10, 24, 36), 'しない');
    expect(deadline(d)).toBeNull();
    const log = toastLog(d);
    vi.advanceTimersByTime(30 * HOUR);
    expect(log.filter(t => !t.startsWith('アラーム'))).toEqual([]);
  });

  it('1時間前: 未配置でも、いちばん早い予定の「開始 − 1時間」に知らせる。同じ予定・同じ期限は二度知らせない', () => {
    const n = fakeNotify('granted');
    n.tabHidden = true;
    const { d } = boot(at(10, 24, 36), '1時間前');
    expect(d.g.off.agenda).toBe(true);
    expect(deadline(d)).toBe(at(13, 0));
    const log = toastLog(d);
    vi.advanceTimersByTime(at(12, 59, 59) - at(10, 24, 36));
    expect(log).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(log).toEqual(['14:00 レビュー']);
    expect(n.shown).toEqual([{ title: '予定', body: '14:00 レビュー', tag: 'lgd-agenda:agenda:1:' + String(at(13, 0)) }]);
    // Next: 定例 tomorrow 10:00 → 9:00 tomorrow.
    expect(deadline(d)).toBe(at(9, 0, 0, 20));
    // A re-plan (an unrelated edit of the record) does not notify レビュー again.
    d.setData<AgendaData>('agenda', { events: [...d.dataOf<AgendaData>('agenda').events] });
    runtimeOf(d).sched.run();
    vi.advanceTimersByTime(at(9, 0, 0, 20) - at(13, 0));
    expect(log).toEqual(['14:00 レビュー', '10:00 定例']);
  });

  it('終日の予定: 開始時ならその日の 9:00、1日前なら前の日の 9:00', () => {
    fakeNotify('granted');
    const { d } = boot(at(10, 0), '開始時');
    d.setData<AgendaData>('agenda', { events: [ev(9, at(0, 0, 0, 20), '休み', false)] });
    expect(deadline(d)).toBe(at(9, 0, 0, 20));
    d.setCfg('agenda', 'lead', '1日前');
    // 19日 9:00 is already past (10:00): nothing is due and nothing more is planned.
    expect(deadline(d)).toBeNull();
    r?.stop();
    const { d: d2 } = boot(at(8, 0), '1日前');
    d2.setData<AgendaData>('agenda', { events: [ev(9, at(0, 0, 0, 20), '休み', false)] });
    expect(deadline(d2)).toBe(at(9, 0));
    const log = toastLog(d2);
    vi.advanceTimersByTime(HOUR);
    expect(log).toEqual(['明日 休み']);
  });

  it('期限を1分より前に過ぎたものは知らせない（開き直し・スリープ・裏のタブ）。1分以内なら遅れても知らせる', () => {
    fakeNotify('granted');
    // Opened at 13:02: レビュー (due 13:00) is too late.
    const { d } = boot(at(13, 2), '1時間前');
    const log = toastLog(d);
    expect(deadline(d)).toBe(at(9, 0, 0, 20));
    vi.advanceTimersByTime(HOUR);
    expect(log).toEqual([]);
    r?.stop();
    // Opened at 13:00:30: within the minute, notified at once.
    const { d: d2 } = boot(at(13, 0, 30), '1時間前');
    const log2 = toastLog(d2);
    vi.advanceTimersByTime(0);
    expect(log2).toEqual(['14:00 レビュー']);
    r?.stop();
    // The timer held back (sleep) until 13:05: judged by the clock then, not notified.
    const { d: d3 } = boot(at(12, 59), '1時間前');
    const log3 = toastLog(d3);
    vi.setSystemTime(at(13, 5));
    runtimeOf(d3).sched.run();
    expect(log3).toEqual([]);
    expect(deadline(d3)).toBe(at(9, 0, 0, 20));
  });

  it('記録の追加・変更・削除と設定の変更で立て直す', () => {
    fakeNotify('granted');
    const { d } = boot(at(10, 24, 36), '10分前');
    expect(deadline(d)).toBe(at(13, 50));
    // Added (via the same helper as メモからの追加): an earlier event comes first.
    d.setData<AgendaData>('agenda', addEvent(d.dataOf<AgendaData>('agenda'), ev(10, at(11, 0), '電話')));
    expect(deadline(d)).toBe(at(10, 50));
    // Changed: moved later.
    d.setData<AgendaData>('agenda', { events: d.dataOf<AgendaData>('agenda').events.map(e => (e.id === 10 ? { ...e, ts: at(16, 0) } : e)) });
    expect(deadline(d)).toBe(at(13, 50));
    // Deleted.
    d.setData<AgendaData>('agenda', { events: [] });
    expect(deadline(d)).toBeNull();
    d.setData<AgendaData>('agenda', initialAgenda(at(10, 24, 36)));
    d.setCfg('agenda', 'lead', '3時間前');
    expect(deadline(d)).toBe(at(11, 0));
    d.setCfg('agenda', 'lead', 'しない');
    expect(deadline(d)).toBeNull();
  });

  it('予定の時刻を変えると新しい期限でもう一度知らせる。名前だけ変えても同じ期限では知らせない', () => {
    fakeNotify('granted');
    const { d } = boot(at(13, 49), '10分前');
    d.setData<AgendaData>('agenda', { events: [ev(1, at(14, 0), 'レビュー')] });
    const log = toastLog(d);
    vi.advanceTimersByTime(MIN);
    expect(log).toEqual(['14:00 レビュー']);
    d.setData<AgendaData>('agenda', { events: [ev(1, at(14, 0), 'レビュー（変更）')] });
    vi.advanceTimersByTime(5 * MIN);
    expect(log).toEqual(['14:00 レビュー']);
    d.setData<AgendaData>('agenda', { events: [ev(1, at(14, 30), 'レビュー（変更）')] });
    expect(deadline(d)).toBe(at(14, 20));
    vi.advanceTimersByTime(25 * MIN);
    expect(log).toEqual(['14:00 レビュー', '14:30 レビュー（変更）']);
  });

  it('人前では隠すの間も見張りは続き、知らせは伏せた文になる', () => {
    const n = fakeNotify('granted');
    n.tabHidden = true;
    const { d } = boot(at(12, 59), '1時間前');
    d.g.gs.veil = true;
    expect(d.veiled('agenda')).toBe(true);
    const log = toastLog(d);
    vi.advanceTimersByTime(MIN);
    expect(log).toEqual([VEILED_TOAST]);
    expect(JSON.stringify(n.shown)).not.toContain('レビュー');
  });

  it('予定が並びから消えたら（読み込み・元に戻す）見張りを止める', () => {
    fakeNotify('granted');
    const { d } = boot(at(10, 24, 36), '1時間前');
    expect(deadline(d)).toBe(at(13, 0));
    d.g.order = d.g.order.filter(id => id !== 'agenda');
    expect(runtimeOf(d).started()).not.toContain('agenda');
    expect(deadline(d)).toBeNull();
  });

  it('許可のお願い: 設定でタイミングを選んだときだけ出す。「通知しない」で「しない」に戻す。始めからオンなら出さない', async () => {
    const n = fakeNotify('default');
    const { d } = boot(at(10, 24, 36));
    expect(permAskOf(d, 'agenda')).toBeNull();
    d.setCfg('agenda', 'lead', '30分前');
    expect(permAskOf(d, 'agenda')).toEqual({ perm: 'notify', st: 'ask' });
    // 「通知しない」: back to 「しない」, the browser is not asked.
    permCover(d, 'agenda')?.alt?.fn();
    expect(permAskOf(d, 'agenda')).toBeNull();
    expect(d.cfgOf('agenda', 'lead')).toBe('しない');
    expect(n.requests).toBe(0);
    // 「通知を許可」: the browser is asked only from the card.
    d.setCfg('agenda', 'lead', '開始時');
    permCover(d, 'agenda')?.ok?.fn();
    await vi.waitFor(() => { expect(permAskOf(d, 'agenda')).toBeNull(); });
    expect(n.requests).toBe(1);
    // Between two times: no card (and none needed once allowed).
    d.setCfg('agenda', 'lead', '1日前');
    expect(permAskOf(d, 'agenda')).toBeNull();
    r?.stop();
    // Already on at start (a reload): no card.
    const a = boot(at(10, 0), '1時間前', memoryStore());
    await nextTick();
    a.stop();
    fakeNotify('default');
    const b = boot(at(10, 0), undefined, a.store);
    expect(b.d.cfgOf('agenda', 'lead')).toBe('1時間前');
    expect(permAskOf(b.d, 'agenda')).toBeNull();
    expect(deadline(b.d)).toBe(at(13, 0));
  });
});
