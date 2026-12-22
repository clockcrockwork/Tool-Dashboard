/**
 * 共有の知らせ（アラーム）を2〜3枚のタブで（P3a、レビュー 2026-12-05 #33）. 担当のタブ（Web Locks の見本 `fakeLocks`）と、
 * 知らせた発火の記録（`fired.ts`、アプリでは localStorage でタブ間に共有）を本物と同じ順に組んで、欠落・重複・続けての引き継ぎを確かめる。
 *
 * 裏のタブの timer の遅れは、時計だけを進めて timer を動かさないことで表す（`vi.setSystemTime`）。前面に来たときは、アプリと
 * 同じく先に担当（owner）が、続いて実行管理（runtime）が `visibilitychange` を受ける。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, watch } from 'vue';
import { memoryStore, type SectionStore } from '../store/persist';
import { Dashboard } from '../store/store';
import { WIDGET_DATA } from '../../widgets/index';
import { memoryFiredLog, type FiredLog } from './fired';
import { resetNotifyApi } from './notify';
import { webLockOwner, type LockManagerLike, type PageLike, type TabOwner } from './owner';
import { runtimeOf, type PageVisibility } from './runtime';
import { fakeLocks, fakeNotify, flushMicro, runDash, type RunDash } from './test-fixtures';
import type { AgendaData } from '../../widgets/agenda/data';

const at = (h: number, m: number, s = 0): number => new Date(2026, 10, 20, h, m, s).getTime();

/** One document for both listeners (the owner first, as in main.ts). */
function tabDoc(hidden: boolean): { doc: PageLike; page: PageVisibility; show: () => void; hide: () => void } {
  const fns: (() => void)[] = [];
  const st = { hidden };
  const doc = {
    get hidden() { return st.hidden; },
    addEventListener: (_t: string, f: () => void) => { fns.push(f); },
    removeEventListener: (_t: string, f: () => void) => { const i = fns.indexOf(f); if (i >= 0) fns.splice(i, 1); },
  } as unknown as PageLike;
  const page: PageVisibility = { hidden: () => st.hidden, onChange: (fn) => { fns.push(fn); return () => { const i = fns.indexOf(fn); if (i >= 0) fns.splice(i, 1); }; } };
  const fire = (): void => { for (const f of [...fns]) f(); };
  return { doc, page, show: () => { st.hidden = false; fire(); }, hide: () => { st.hidden = true; fire(); } };
}

type Tab = { r: RunDash; owner: TabOwner; show: () => void; hide: () => void; log: string[]; close: () => void };
const tabs: Tab[] = [];

/** `store`: the saved data (one store for several tabs, or a reopen, shares what was saved). */
async function openTab(locks: LockManagerLike, fired: FiredLog, hidden: boolean, store: SectionStore = memoryStore()): Promise<Tab> {
  const t = tabDoc(hidden);
  const owner = webLockOwner(locks, ['alarm', 'agenda', 'countdown'], t.doc);
  await owner.ready;
  const r = runDash(store, { owner, fired, page: t.page });
  const log: string[] = [];
  const scope = effectScope(true);
  const seen = new Set<number>();
  scope.run(() => {
    watch(() => r.d.ui.toasts, (ts) => { for (const x of ts) if (!seen.has(x.id)) { seen.add(x.id); log.push(x.text); } }, { flush: 'sync', immediate: true });
  });
  const tab: Tab = { r, owner, show: t.show, hide: t.hide, log, close: () => { r.stop(); owner.stop(); scope.stop(); } };
  tabs.push(tab);
  return tab;
}
const rings = (t: Tab): number => t.log.filter(x => x === 'アラーム 07:00').length;

beforeEach(() => { vi.useFakeTimers({ now: at(6, 59, 50), toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); fakeNotify('granted'); });
afterEach(() => { for (const t of tabs.splice(0)) t.close(); vi.useRealTimers(); resetNotifyApi(); });

describe('アラームを2枚以上のタブで（担当の引き取り・発火ごとに一度）', () => {
  it('裏の担当 A と裏の B。07:00:20 に B を前面へ（A の timer は遅れている）: B が一度だけ鳴らし、遅れて来た A は鳴らさない', async () => {
    const locks = fakeLocks(), fired = memoryFiredLog();
    const a = await openTab(locks, fired, true);
    const b = await openTab(locks, fired, true);
    expect([a.owner.owns('alarm'), b.owner.owns('alarm')]).toEqual([true, false]);
    vi.setSystemTime(at(7, 0, 20));
    b.show();
    await flushMicro();
    expect(b.owner.owns('alarm')).toBe(true);
    expect(rings(b)).toBe(1);
    // A's held-back timer comes at last.
    vi.setSystemTime(at(7, 0, 50));
    runtimeOf(a.r.d).sched.run();
    expect(rings(a)).toBe(0);
    expect(runtimeOf(a.r.d).waitingKeys()).toEqual([]);
    expect(rings(b)).toBe(1);
  });

  it('担当 A が 07:00 に鳴らしたあとで B を前面へ: B は鳴らさない（重複しない）', async () => {
    const locks = fakeLocks(), fired = memoryFiredLog();
    const a = await openTab(locks, fired, true);
    const b = await openTab(locks, fired, true);
    vi.advanceTimersByTime(10_000);
    expect(rings(a)).toBe(1);
    vi.setSystemTime(at(7, 0, 20));
    b.show();
    await flushMicro();
    expect(b.owner.owns('alarm')).toBe(true);
    runtimeOf(b.r.d).sched.run();
    expect(rings(a) + rings(b)).toBe(1);
  });

  it('担当でないタブが判定した分は、1分を過ぎてから担当になっても鳴らさない', async () => {
    const locks = fakeLocks(), fired = memoryFiredLog();
    const a = await openTab(locks, fired, true);
    const b = await openTab(locks, fired, true);
    vi.setSystemTime(at(7, 0, 30));
    runtimeOf(b.r.d).sched.run();
    expect(runtimeOf(b.r.d).waitingKeys()).toHaveLength(1);
    vi.setSystemTime(at(7, 1, 5));
    a.close();
    await flushMicro();
    expect(b.owner.owns('alarm')).toBe(true);
    expect(rings(b)).toBe(0);
  });

  it('続けての引き継ぎ（A を閉じる → C を前面へ → C を閉じる）のあとも B が担当で、07:00 に一度だけ鳴る', async () => {
    const locks = fakeLocks(), fired = memoryFiredLog();
    const a = await openTab(locks, fired, false);
    const b = await openTab(locks, fired, true);
    const c = await openTab(locks, fired, true);
    a.close();
    await flushMicro();
    c.show();
    await flushMicro();
    c.close();
    await flushMicro();
    expect(b.owner.owns('alarm')).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(rings(b)).toBe(1);
    expect(rings(a) + rings(c)).toBe(0);
  });
});

describe('新しく前面で開いたタブ（レビュー 2026-12-06 #33）', () => {
  it('裏の担当 A、前面で新しく開いた B（show は呼ばない）: B が担当になり 07:00 に一度だけ鳴らす。遅れて来た A は鳴らさない', async () => {
    const locks = fakeLocks(), fired = memoryFiredLog();
    const a = await openTab(locks, fired, true);
    const b = await openTab(locks, fired, false);
    await flushMicro();
    expect([a.owner.owns('alarm'), b.owner.owns('alarm')]).toEqual([false, true]);
    vi.advanceTimersByTime(10_000);
    expect(rings(b)).toBe(1);
    // A's background timer, held back to once a minute, comes at 07:01:01.
    vi.setSystemTime(at(7, 1, 1));
    runtimeOf(a.r.d).sched.run();
    expect(rings(a)).toBe(0);
    expect(rings(b)).toBe(1);
  });
});

/**
 * B judges a firing while A is in charge (it waits), then the setting changes in B, then A closes and B takes the charge.
 * `change` null: nothing changes (the firing is told once, as before).
 */
async function waitThenChange(prep: (t: Tab) => void, change: ((t: Tab) => void) | null): Promise<Tab> {
  const locks = fakeLocks(), fired = memoryFiredLog();
  const a = await openTab(locks, fired, true);
  const b = await openTab(locks, fired, true);
  // A's timers are held back (only the clock moves); B judges.
  prep(b);
  vi.setSystemTime(at(7, 0, 10));
  runtimeOf(b.r.d).sched.run();
  expect(runtimeOf(b.r.d).waitingKeys()).toHaveLength(1);
  vi.setSystemTime(at(7, 0, 20));
  change?.(b);
  a.close();
  await flushMicro();
  expect(b.owner.owns('alarm')).toBe(true);
  expect(runtimeOf(b.r.d).waitingKeys()).toEqual([]);
  return b;
}

describe('待っている発火は、知らせる前に今の設定で確かめる（レビュー 2026-12-06 #33）', () => {
  const alarmOnly = (): void => {};
  it('アラーム: 何も変えなければ一度鳴る', async () => {
    const b = await waitThenChange(alarmOnly, null);
    expect(rings(b)).toBe(1);
  });
  it('アラーム: 待っている間にオフにすると鳴らない', async () => {
    const b = await waitThenChange(alarmOnly, (t) => { t.r.d.setData('alarm', { on: [false, false] }); });
    expect(rings(b)).toBe(0);
  });
  it('アラーム: 待っている間に時刻を変えると鳴らない', async () => {
    const b = await waitThenChange(alarmOnly, (t) => { t.r.d.setCfg('alarm', 'a1', '07:30'); });
    expect(rings(b)).toBe(0);
  });

  const meeting = (t: Tab): void => {
    t.r.d.setData('alarm', { on: [false, false] });
    // 08:00 の会議、既定の1時間前 → 07:00 に知らせる.
    t.r.d.setData<AgendaData>('agenda', { events: [{ id: 99, ts: at(8, 0), hasTime: true, n: '会議', c: 'a1' }] });
  };
  const told = (t: Tab): number => t.log.filter(x => x.includes('会議')).length;
  it('予定: 何も変えなければ一度知らせる', async () => {
    const b = await waitThenChange(meeting, null);
    expect(told(b)).toBe(1);
  });
  it('予定: 待っている間に予定を消すと知らせない', async () => {
    const b = await waitThenChange(meeting, (t) => { t.r.d.setData<AgendaData>('agenda', { events: [] }); });
    expect(told(b)).toBe(0);
  });
  it('予定: 待っている間に通知を「しない」にすると知らせない', async () => {
    const b = await waitThenChange(meeting, (t) => { t.r.d.setCfg('agenda', 'lead', 'しない'); });
    expect(told(b)).toBe(0);
  });

  const deadline = (t: Tab): void => {
    t.r.d.setData('alarm', { on: [false, false] });
    t.r.d.setCfg('countdown', 'label', '締め切り');
    t.r.d.setCfg('countdown', 'date', '2026-11-20');
  };
  const day = (t: Tab): number => t.log.filter(x => x.includes('締め切り')).length;
  it('カウントダウン: 何も変えなければ一度知らせる', async () => {
    const b = await waitThenChange(deadline, null);
    expect(day(b)).toBe(1);
  });
  it('カウントダウン: 待っている間に「当日に通知」をオフにすると知らせない', async () => {
    const b = await waitThenChange(deadline, (t) => { t.r.d.setCfg('countdown', 'notify', false); });
    expect(day(b)).toBe(0);
  });
  it('カウントダウン: 待っている間に日付を変えると知らせない', async () => {
    const b = await waitThenChange(deadline, (t) => { t.r.d.setCfg('countdown', 'date', '2026-12-24'); });
    expect(day(b)).toBe(0);
  });
  // Review 2026-12-10 #33: the waiting firing was dropped, and the day stayed judged in B, so turning it back on that day told nothing.
  it('カウントダウン: 待っている間にオフにして担当が移ったあと、同じ日にオンへ戻すと一度知らせる', async () => {
    const b = await waitThenChange(deadline, (t) => { t.r.d.setCfg('countdown', 'notify', false); });
    expect(day(b)).toBe(0);
    b.r.d.setCfg('countdown', 'notify', true);
    runtimeOf(b.r.d).sched.run();
    expect(day(b)).toBe(1);
    b.r.d.setCfg('countdown', 'notify', false);
    b.r.d.setCfg('countdown', 'notify', true);
    runtimeOf(b.r.d).sched.run();
    expect(day(b)).toBe(1);
  });
  it('カウントダウン: 待っている間に日付を変えて担当が移ったあと、同じ日に日付を戻すと一度知らせる', async () => {
    const b = await waitThenChange(deadline, (t) => { t.r.d.setCfg('countdown', 'date', '2026-12-24'); });
    expect(day(b)).toBe(0);
    b.r.d.setCfg('countdown', 'date', '2026-11-20');
    runtimeOf(b.r.d).sched.run();
    expect(day(b)).toBe(1);
  });
  it('カウントダウン: 待っている間にオフ→オンに戻すと、担当が移ったときに一度だけ知らせる', async () => {
    const b = await waitThenChange(deadline, (t) => {
      t.r.d.setCfg('countdown', 'notify', false);
      t.r.d.setCfg('countdown', 'notify', true);
      runtimeOf(t.r.d).sched.run();
    });
    expect(day(b)).toBe(1);
  });
});

describe('知らせる文と、知らせた記録（レビュー 2026-12-08 #33）', () => {
  it('予定: 待っている間に予定名を直すと、新しい名前で知らせる', async () => {
    const b = await waitThenChange((t) => {
      t.r.d.setData('alarm', { on: [false, false] });
      t.r.d.setData<AgendaData>('agenda', { events: [{ id: 99, ts: at(8, 0), hasTime: true, n: '旧会議', c: 'a1' }] });
    }, (t) => { t.r.d.setData<AgendaData>('agenda', { events: [{ id: 99, ts: at(8, 0), hasTime: true, n: '新会議', c: 'a1' }] }); });
    expect(b.log.filter(x => x.includes('新会議'))).toHaveLength(1);
    expect(b.log.filter(x => x.includes('旧会議'))).toHaveLength(0);
  });
  it('カウントダウン: 待っている間に名前を直すと、新しい名前で知らせる', async () => {
    const b = await waitThenChange((t) => {
      t.r.d.setData('alarm', { on: [false, false] });
      t.r.d.setCfg('countdown', 'label', '旧締め切り');
      t.r.d.setCfg('countdown', 'date', '2026-11-20');
    }, (t) => { t.r.d.setCfg('countdown', 'label', '新締め切り'); });
    expect(b.log.filter(x => x.includes('新締め切り'))).toHaveLength(1);
    expect(b.log.filter(x => x.includes('旧締め切り'))).toHaveLength(0);
  });

  /** A in charge with its timers held back, B (not in charge, the same saved data) judges the day of the countdown. */
  async function judgedByB(): Promise<{ store: SectionStore; locks: LockManagerLike; fired: FiredLog; a: Tab; b: Tab }> {
    const locks = fakeLocks(), fired = memoryFiredLog(), store = memoryStore();
    const a = await openTab(locks, fired, true, store);
    const b = await openTab(locks, fired, true, store);
    b.r.d.setData('alarm', { on: [false, false] });
    b.r.d.setCfg('countdown', 'label', '締め切り');
    b.r.d.setCfg('countdown', 'date', '2026-11-20');
    runtimeOf(b.r.d).sched.run();
    expect(runtimeOf(b.r.d).waitingKeys()).toHaveLength(1);
    await flushMicro();
    return { store, locks, fired, a, b };
  }
  const dayOf = (t: Tab): number => t.log.filter(x => x.includes('締め切り')).length;

  it('カウントダウン: 担当でないタブが判定しただけでは「知らせた」と保存しない。どのタブも知らせずに閉じたら、同じ日に開き直すと知らせる', async () => {
    const { store, fired, a, b } = await judgedByB();
    expect(b.r.d.dataOf<{ told?: string } | undefined>('countdown')?.told).not.toBe('2026-11-20');
    expect(dayOf(a) + dayOf(b)).toBe(0);
    b.close();
    a.close();
    await flushMicro();
    const c = await openTab(fakeLocks(), fired, false, store);
    await flushMicro();
    runtimeOf(c.r.d).sched.run();
    expect(dayOf(c)).toBe(1);
  });
  it('カウントダウン: 知らせたタブが「知らせた」と保存し、同じ日に開き直しても二度は知らせない', async () => {
    const { store, fired, a, b } = await judgedByB();
    a.close();
    await flushMicro();
    expect(dayOf(b)).toBe(1);
    expect(b.r.d.dataOf<{ told?: string } | undefined>('countdown')?.told).toBe('2026-11-20');
    b.close();
    await flushMicro();
    const c = await openTab(fakeLocks(), memoryFiredLog(), false, store);
    await flushMicro();
    runtimeOf(c.r.d).sched.run();
    expect(dayOf(c)).toBe(0);
    void fired;
  });
});


describe('担当が移ったことを見張りに知らせる（RunCtx.onOwner、P4g の受け渡し）', () => {
  it('前の担当のタブを閉じると、次のタブの見張りが知らされ、owns が true になる', async () => {
    const locks = fakeLocks();
    const seen: boolean[] = [];
    const open = async (hidden: boolean) => {
      const t = tabDoc(hidden);
      const owner = webLockOwner(locks, [], t.doc);
      await owner.ready;
      const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA });
      let owns = (): boolean => false;
      const stop = runtimeOf(d).start({ share: { start: (ctx) => {
        owns = () => ctx.owns('share');
        if (hidden) ctx.onOwner(() => { seen.push(ctx.owns('share')); });
      } } }, { owner, page: t.page });
      return { owns: () => owns(), close: () => { stop(); owner.stop(); } };
    };
    const a = await open(false);
    const b = await open(true);
    // `share` is asked for on first use.
    expect([a.owns(), b.owns()]).toEqual([false, false]);
    await flushMicro();
    expect([a.owns(), b.owns()]).toEqual([true, false]);
    a.close();
    await flushMicro();
    expect(b.owns()).toBe(true);
    expect(seen.at(-1)).toBe(true);
    b.close();
  });
});
