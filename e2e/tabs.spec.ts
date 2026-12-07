import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';

/**
 * P3a タブを何枚も開いたとき（実装ガイド 7.3）: 片方のタブの変更がもう片方に出る（storage イベント）、アラームの知らせは
 * 担当の1枚だけが出し（Web Locks）、そのタブを閉じると別のタブが引き継ぐ。同じブラウザの2つのタブ（同じ context）で確かめる。
 */
test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });

const KINDS = ['memo', 'alarm'];
async function seed(context: BrowserContext, alarmOn: boolean[] = [false, false]): Promise<void> {
  const items: Record<string, string> = {
    'lgd.v1:global': JSON.stringify({
      v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: Object.keys(REGISTRY),
      off: Object.fromEntries(Object.keys(REGISTRY).filter(k => !KINDS.includes(k)).map(k => [k, true])),
      place: Object.fromEntries(KINDS.map(k => [k, 'g0'])),
    }),
    'lgd.v1:w:alarm': JSON.stringify({ v: 1, dv: 1, cfg: {}, data: { on: alarmOn } }),
  };
  // Seeded once for the whole browser (both tabs share localStorage).
  await context.addInitScript((s) => {
    if (localStorage.getItem('__seeded')) return;
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    localStorage.setItem('__seeded', '1');
  }, items);
}
async function openTab(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('.w[data-wid="memo"]')).toBeVisible();
  return page;
}
const alarmToasts = (page: Page, hm: string) => page.locator('.toast').filter({ hasText: 'アラーム ' + hm });

test('片方のタブで書いたメモが、もう片方のタブにも出る（書き戻さない）', async ({ context }) => {
  await seed(context);
  const a = await openTab(context);
  const b = await openTab(context);
  const memoA = a.locator('.w[data-wid="memo"] textarea');
  await memoA.fill('タブ A で書いた');
  await expect(b.locator('.w[data-wid="memo"] textarea')).toHaveValue('タブ A で書いた');
  // B did not write it back over A's text, and A keeps it after a reload
  await a.reload();
  await expect(a.locator('.w[data-wid="memo"] textarea')).toHaveValue('タブ A で書いた');
});

/** The lock `lgd:alarm`, held and queued (one tab in charge, the other waiting in line). */
const alarmLock = (page: Page) => page.evaluate(async () => {
  const q = await navigator.locks.query();
  return [q.held?.filter(l => l.name === 'lgd:alarm').length, q.pending?.filter(l => l.name === 'lgd:alarm').length];
});

test('アラームは担当の1枚だけが知らせ、そのタブを閉じると別のタブが引き継ぐ。前面で新しく開いたタブが担当を引き取る', async ({ context }) => {
  await context.clock.install({ time: new Date('2026-11-19T06:59:00+09:00') });
  await seed(context, [true, true]);
  const a = await openTab(context);
  // B opens in front (a new page is shown, as a tab opened from a bookmark): it takes the charge from A at once (review
  // 2026-12-06 #33: it used to wait in line behind A, which kept the charge from the background).
  const b = await openTab(context);
  await expect.poll(() => alarmLock(b)).toEqual([1, 1]);
  await context.clock.pauseAt(new Date('2026-11-19T06:59:50+09:00'));
  await context.clock.runFor(11_000);
  await expect(alarmToasts(b, '07:00')).toHaveCount(1);
  await expect(alarmToasts(a, '07:00')).toHaveCount(0);
  await b.close();
  // The lock passes back to A shortly after B closes (the browser releases it asynchronously); wait until nobody is queued.
  await expect.poll(() => alarmLock(a)).toEqual([1, 0]);
  await context.clock.pauseAt(new Date('2026-11-19T22:29:50+09:00'));
  await context.clock.runFor(11_000);
  await expect(alarmToasts(a, '22:30')).toHaveCount(1);
});
