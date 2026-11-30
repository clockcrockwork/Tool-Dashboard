/**
 * カウントダウンの当日の知らせ（runner.ts、利用者の決定 2026-11-29）. View を描かずに、アプリと同じ Dashboard（保存の watcher ＋
 * WIDGET_RUNNERS）を fake timers で動かす: 未配置でも知らせる、期限を過ぎた当日に開くと1回、前日以前は知らせない、二度知らせない、
 * 設定の変更で立て直す、人前では隠すで伏せる、設定パネルの操作から許可のお願い.
 */
import { countdownData } from './data';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, watch } from 'vue';
import { memoryStore } from '../../app/store/persist';
import { VEILED_TOAST, notifyAskOf, resetNotifyApi } from '../../app/runtime/notify';
import { permCover } from '../../app/runtime/permission';
import { runtimeOf } from '../../app/runtime/runtime';
import { fakeNotify, runDash, type RunDash } from '../../app/runtime/test-fixtures';
import { countdownDay, countdownDays, countdownMsg } from './countdown';

const at = (h: number, m: number, s = 0, day = 19): number => new Date(2026, 10, day, h, m, s).getTime();
const KEY = 'countdown|';
const TOLD = '「締め切り」の日になりました';

let r: RunDash | null = null;
function boot(now: number, store = memoryStore()): RunDash {
  vi.setSystemTime(now);
  r = runDash(store);
  return r;
}
/** Every toast shown from now on (they fade after 3 s, so they are collected as they come). */
function toastLog(d: RunDash['d']): string[] {
  const seen = new Set<number>(d.ui.toasts.map(t => t.id));
  const log: string[] = [];
  effectScope(true).run(() => {
    watch(() => d.ui.toasts, (ts) => {
      for (const x of ts) if (!seen.has(x.id)) { seen.add(x.id); log.push(x.text); }
    }, { flush: 'sync' });
  });
  return log;
}
/** A store whose countdown has `date` and the name 締め切り (saved by a first run, as after a reload). */
async function savedWith(date: string, extra: Record<string, string | boolean> = {}): Promise<ReturnType<typeof memoryStore>> {
  const store = memoryStore();
  const first = boot(at(9, 0, 0, 1), store);
  first.d.setCfg('countdown', 'label', '締め切り');
  first.d.setCfg('countdown', 'date', date);
  for (const [k, v] of Object.entries(extra)) first.d.setCfg('countdown', k, v);
  await nextTick();
  first.stop();
  r = null;
  return store;
}

beforeEach(() => { vi.useFakeTimers({ now: at(10, 24, 36) }); });
afterEach(() => { r?.stop(); r = null; vi.useRealTimers(); resetNotifyApi(); });

describe('countdown の期限と文', () => {
  it('the day runs from its local 0:00 to the next 0:00; only real dates', () => {
    expect(countdownDay('2026-11-20')).toEqual({ start: at(0, 0, 0, 20), end: at(0, 0, 0, 21) });
    expect(countdownDay('2026-12-31')?.end).toBe(new Date(2027, 0, 1).getTime());
    for (const bad of ['', '2026-02-30', '2026-1-01', 'abc']) expect(countdownDay(bad)).toBeNull();
  });
  it('the notice: the name in quotes, one key per placement and date', () => {
    expect(countdownMsg('countdown', '締め切り', '2026-11-20')).toEqual({
      key: 'countdown:countdown:2026-11-20', text: TOLD, title: 'カウントダウン', body: TOLD + '（11月20日）', kind: 'info',
    });
    expect(countdownMsg('countdown~2', '  ', '2026-11-20').text).toBe('カウントダウンの日になりました');
  });
  it('the day count is unchanged (42 days to the year end)', () => {
    expect(countdownDays('2026-12-31', new Date(at(10, 24, 36)))).toBe('42');
  });
});

describe('カウントダウン（当日の知らせ）', () => {
  it('未配置・部品なしでも、日付の 0:00 に一度だけ知らせる（timer は期限に1本）', () => {
    fakeNotify('granted');
    const { d } = boot(at(23, 59, 50));
    expect(d.g.off.countdown).toBe(true);
    d.setCfg('countdown', 'label', '締め切り');
    d.setCfg('countdown', 'date', '2026-11-20');
    const rt = runtimeOf(d);
    expect(rt.started()).toContain('countdown');
    expect(rt.sched.when(KEY)).toBe(at(0, 0, 0, 20));
    const log = toastLog(d);
    vi.advanceTimersByTime(9_999);
    expect(log).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(log).toEqual([TOLD]);
    // Told: no deadline is kept for that date.
    expect(rt.sched.has(KEY)).toBe(false);
    vi.advanceTimersByTime(60 * 60_000);
    rt.sched.run();
    expect(log).toEqual([TOLD]);
  });
  it('期限を過ぎて当日に開いたら、1回だけ知らせる（ブラウザの通知はタブが裏のときだけ）', async () => {
    const store = await savedWith('2026-11-20');
    const f = fakeNotify('granted');
    f.tabHidden = true;
    const { d } = boot(at(15, 0, 0, 20), store);
    const log = toastLog(d);
    vi.advanceTimersByTime(0);
    expect(log).toEqual([TOLD]);
    expect(f.shown).toEqual([{ title: 'カウントダウン', body: TOLD + '（11月20日）', tag: 'lgd-countdown:countdown:2026-11-20' }]);
    vi.advanceTimersByTime(60 * 60_000);
    expect(log).toEqual([TOLD]);
  });
  it('日付が過ぎていたら知らせない（前日以前に期限を作らない）', async () => {
    const store = await savedWith('2026-11-18');
    fakeNotify('granted');
    const { d } = boot(at(0, 0, 5), store);
    const log = toastLog(d);
    expect(runtimeOf(d).sched.has(KEY)).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect(log).toEqual([]);
  });
  it('timer が遅れて日をまたいだ（裏のタブ・スリープ）: 戻ったときに時刻から判定し、過ぎた日は知らせない', () => {
    fakeNotify('granted');
    const { d, page } = boot(at(23, 59, 50));
    d.setCfg('countdown', 'date', '2026-11-20');
    const log = toastLog(d);
    page.setHidden(true);
    vi.setSystemTime(at(0, 0, 10, 21));
    page.setHidden(false);
    expect(log).toEqual([]);
    expect(runtimeOf(d).sched.has(KEY)).toBe(false);
  });
  it('二度知らせない: 名前を変えても、通知を切って入れ直しても、同じ日付はもう知らせない', () => {
    fakeNotify('granted');
    const { d } = boot(at(8, 0, 0));
    d.setCfg('countdown', 'label', '締め切り');
    const log = toastLog(d);
    d.setCfg('countdown', 'date', '2026-11-19');
    vi.advanceTimersByTime(0);
    expect(log).toEqual([TOLD]);
    d.setCfg('countdown', 'label', '提出');
    d.setCfg('countdown', 'notify', false);
    d.setCfg('countdown', 'notify', true);
    vi.advanceTimersByTime(60_000);
    runtimeOf(d).sched.run();
    expect(log).toEqual([TOLD]);
  });
  it('開き直しても、同じ日はもう知らせない（知らせた日付を記録に保存。利用者の決定 2026-11-30「当日一回」）', async () => {
    const store = await savedWith('2026-11-19');
    fakeNotify('granted');
    const a = boot(at(8, 0, 0), store);
    const log = toastLog(a.d);
    vi.advanceTimersByTime(0);
    expect(log).toEqual([TOLD]);
    expect(a.d.dataOf<{ told: string }>('countdown').told).toBe('2026-11-19');
    await nextTick();
    a.stop();
    r = null;
    const b = boot(at(9, 0, 0), store);
    const log2 = toastLog(b.d);
    vi.advanceTimersByTime(60_000);
    runtimeOf(b.d).sched.run();
    expect(log2).toEqual([]);
    // 別の日付に変えたら、その日にはまた1回知らせる.
    b.d.setCfg('countdown', 'date', '2026-11-20');
    vi.advanceTimersByTime(at(0, 0, 1, 20) - at(9, 1, 0));
    runtimeOf(b.d).sched.run();
    expect(log2.filter(t => t === TOLD)).toEqual([TOLD]);
  });
  it('the record keeps only a real date; a broken one means not told yet', () => {
    expect(countdownData.sanitize({ told: '2026-11-19' }, 0)).toEqual({ told: '2026-11-19' });
    expect(countdownData.sanitize({ told: 'x' }, 0)).toEqual({ told: '' });
    expect(countdownData.sanitize({}, 0)).toEqual({ told: '' });
    expect(countdownData.sanitize(null, 0)).toBeNull();
  });
  it('設定の変更で予定を立て直す: 日付で期限が移り、「当日に通知」をオフにすると期限も timer も消える', () => {
    fakeNotify('granted');
    const { d } = boot(at(10, 24, 36));
    const rt = runtimeOf(d);
    d.setCfg('countdown', 'label', '締め切り');
    d.setCfg('countdown', 'date', '2026-11-21');
    expect(rt.sched.when(KEY)).toBe(at(0, 0, 0, 21));
    d.setCfg('countdown', 'date', '2026-11-20');
    expect(rt.sched.when(KEY)).toBe(at(0, 0, 0, 20));
    d.setCfg('countdown', 'notify', false);
    expect(rt.sched.has(KEY)).toBe(false);
    const log = toastLog(d);
    vi.setSystemTime(at(0, 0, 5, 20));
    rt.sched.run();
    expect(log).toEqual([]);
    // Turned on again during the day: told once.
    d.setCfg('countdown', 'notify', true);
    vi.advanceTimersByTime(0);
    expect(log).toEqual([TOLD]);
  });
  it('置き場所の変更・一時利用・外す: 予定は変わらない。並びから消えたら期限も消える', () => {
    fakeNotify('granted');
    const { d } = boot(at(10, 24, 36));
    const rt = runtimeOf(d);
    d.setCfg('countdown', 'date', '2026-11-20');
    d.place('countdown', d.g.groups[0]?.id ?? 'g0');
    d.go(1);
    d.unplace('countdown');
    expect(rt.sched.when(KEY)).toBe(at(0, 0, 0, 20));
    d.g.order = d.g.order.filter(id => id !== 'countdown');
    expect(rt.sched.has(KEY)).toBe(false);
  });
  it('人前では隠す: 隠している間も知らせ、伏せた文だけを出す（名前・日付を出さない）', () => {
    const f = fakeNotify('granted');
    f.tabHidden = true;
    const { d } = boot(at(23, 59, 50));
    d.setCfg('countdown', 'label', '締め切り');
    d.setCfg('countdown', 'date', '2026-11-20');
    d.setG('veil', true);
    d.setCfg('countdown', 'veil', true);
    const log = toastLog(d);
    vi.advanceTimersByTime(10_000);
    expect(log).toEqual([VEILED_TOAST]);
    expect(JSON.stringify([log, f.shown])).not.toMatch(/締め切り|11月20日|カウントダウン/);
    expect(f.shown).toHaveLength(1);
  });
  it('許可のお願い: 設定パネルで日付を変えた・「当日に通知」をオンにしたときだけ。断っても画面の中では知らせる', () => {
    fakeNotify('default');
    const { d } = boot(at(23, 59, 0));
    const id = 'countdown';
    // Outside the settings panel (読み込み・元に戻す): not asked.
    d.setCfg(id, 'date', '2026-11-20');
    expect(notifyAskOf(d, id)).toBeNull();
    d.place(id, d.g.groups[0]?.id ?? 'g0');
    d.openPanel('widget', { sel: id });
    d.setCfg(id, 'label', '締め切り');
    expect(notifyAskOf(d, id)).toBeNull();
    d.setCfg(id, 'date', '2026-11-21');
    expect(notifyAskOf(d, id)).toBe('ask');
    expect(permCover(d, id)?.title).toBe('当日に通知しますか？');
    // 「通知しない」 turns the setting off.
    permCover(d, id)?.alt?.fn();
    expect(d.cfgOf(id, 'notify')).toBe(false);
    expect(notifyAskOf(d, id)).toBeNull();
    // Turned on again in the panel: asked again (the permission is still unanswered); closing it keeps the notice.
    d.setCfg(id, 'date', '2026-11-20');
    d.setCfg(id, 'notify', true);
    expect(notifyAskOf(d, id)).toBe('ask');
    d.closePanel();
    const log = toastLog(d);
    vi.advanceTimersByTime(60_000);
    expect(log).toEqual([TOLD]);
  });
});
