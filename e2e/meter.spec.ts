import { expect, test, type Page } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';

/**
 * メーター（端末の状態、利用者の決定 2026-12-03）: 端末の値を本物の経路（`meter/device.ts` のフィード）で読む。
 * 読めない環境では帯を空にして「—」を出し、見本の数（82・61・47）で埋めない。保存しない。docs/lgd/data-feeds.md。
 * 時刻は固定しない（page.clock は performance を差し替えてメモリの API を消すため）。
 */
async function open(page: Page): Promise<void> {
  const items: Record<string, string> = {
    'lgd.v1:global': JSON.stringify({
      v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: Object.keys(REGISTRY),
      off: Object.fromEntries(Object.keys(REGISTRY).filter(k => k !== 'meter').map(k => [k, true])),
      place: { meter: 'g0' },
    }),
  };
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('seeded')) return;
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    sessionStorage.setItem('seeded', '1');
  }, items);
  await page.goto('/');
  await expect(page.locator('.dash')).toBeVisible();
}
const row = (page: Page, key: string) => page.locator('.w[data-wid="meter"] [data-meter="' + key + '"]');

test('reads the device through the feeds; a row it cannot read shows — and an empty bar, not a sample number', async ({ page, browserName }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'getBattery', { configurable: true, value: () => Promise.resolve(Object.assign(new EventTarget(), { level: 0.37, charging: true })) });
  });
  await open(page);
  await expect(row(page, 'battery')).toHaveAttribute('data-state', 'ok');
  await expect(row(page, 'battery').locator('.num')).toHaveText('37');
  await expect(row(page, 'battery')).toHaveAttribute('title', 'バッテリー：37%（充電中）');
  // ストレージはこのサイトの使用量なので、本物の値（たいてい 0）。見本の 61 ではない
  await expect(row(page, 'storage')).toHaveAttribute('data-state', 'ok');
  await expect(row(page, 'storage').locator('.num')).not.toHaveText('61');
  const mem = browserName === 'chromium' ? 'ok' : 'none';
  await expect(row(page, 'memory')).toHaveAttribute('data-state', mem);
  const local = await page.evaluate(() => Object.keys(localStorage).join(' '));
  expect(local).not.toContain('lgd.v1:w:meter');
});

test('「大きな記録」と「設定の保存先」（利用者の決定 U7）: 設定の保存先は localStorage の文字数 ÷ 約500万文字', async ({ page }) => {
  // 1,000,000 characters of another key on this origin (the same limit): about 20%.
  await page.addInitScript(() => { if (!localStorage.getItem('other.app')) localStorage.setItem('other.app', 'x'.repeat(999_991)); });
  await open(page);
  await expect(row(page, 'storage')).toHaveAttribute('title', /^大きな記録：/);
  const st = row(page, 'settings');
  await expect(st).toHaveAttribute('data-state', 'ok');
  await expect(st).toHaveAttribute('title', /^設定の保存先：\d+%（設定と記録の保存先（約5MB）のうち使用中）$/);
  const n = Number(await st.locator('.num').textContent());
  expect(n).toBeGreaterThanOrEqual(20);
  expect(n).toBeLessThan(25);
  // The four rows fit in the 2×1 widget (the prototype has three).
  const box = await page.locator('.w[data-wid="meter"]').boundingBox();
  const rows = await page.locator('.w[data-wid="meter"] [data-meter]').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [r.top, r.bottom]; }));
  expect(rows).toHaveLength(4);
  if (box) for (const [t, b] of rows) { expect(t).toBeGreaterThanOrEqual(box.y); expect(b).toBeLessThanOrEqual(box.y + box.height); }
});

test('without the battery API (Safari, Firefox) the row says it cannot be read', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'getBattery', { configurable: true, value: undefined });
  });
  await open(page);
  await expect(row(page, 'battery')).toHaveAttribute('data-state', 'none');
  await expect(row(page, 'battery').locator('.num')).toHaveText('—');
  await expect(row(page, 'battery')).toHaveAttribute('title', 'バッテリー：この環境では読めません');
  await expect(row(page, 'battery').locator('.mtb > div')).toHaveAttribute('style', /width: 0%/);
});
