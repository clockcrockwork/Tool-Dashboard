/**
 * 共有の知らせ（アラーム）を2〜3枚のタブで（P3a、レビュー 2026-12-05 #33）. 担当のタブ（Web Locks の見本 `fakeLocks`）と、
 * 知らせた発火の記録（`fired.ts`、アプリでは localStorage でタブ間に共有）を本物と同じ順に組んで、欠落・重複・続けての引き継ぎを確かめる。
 *
 * 裏のタブの timer の遅れは、時計だけを進めて timer を動かさないことで表す（`vi.setSystemTime`）。前面に来たときは、アプリと
 * 同じく先に担当（owner）が、続いて実行管理（runtime）が `visibilitychange` を受ける。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, watch } from 'vue';
import { memoryStore } from '../store/persist';
import { memoryFiredLog, type FiredLog } from './fired';
import { resetNotifyApi } from './notify';
import { webLockOwner, type LockManagerLike, type PageLike, type TabOwner } from './owner';
import { runtimeOf, type PageVisibility } from './runtime';
import { fakeLocks, fakeNotify, flushMicro, runDash, type RunDash } from './test-fixtures';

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

async function openTab(locks: LockManagerLike, fired: FiredLog, hidden: boolean): Promise<Tab> {
  const t = tabDoc(hidden);
  const owner = webLockOwner(locks, ['alarm', 'agenda', 'countdown'], t.doc);
  await owner.ready;
  const r = runDash(memoryStore(), { owner, fired, page: t.page });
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
