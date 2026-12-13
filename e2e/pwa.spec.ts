import { expect, test, type BrowserContext, type Page } from '@playwright/test';

/**
 * PWA（P3c、実装ガイド 7.2, docs/lgd/p3.md「P3c PWA」）: オフラインで開ける。新しい版があるときに帯で知らせ、利用者の操作で
 * 入れ替える（勝手に再読み込みしない）。Service Worker は本番のビルドだけなので、playwright.config.ts が :4191 で出している
 * 本番のビルド（`LGD_PROD_URL` で別のものも指せる）に対して、Chromium（PC・スマホ）と WebKit（スマホ）で回す。
 */
const PROD = process.env.LGD_PROD_URL ?? 'http://127.0.0.1:4191/';

test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP', serviceWorkers: 'allow' });

async function seed(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (!localStorage.getItem('lgd.v1:global')) localStorage.setItem('lgd.v1:global', JSON.stringify({ v: 1, tourDone: true }));
  });
}

/** Opens the app and waits until the Service Worker has cached it and controls the page. */
async function openInstalled(page: Page): Promise<void> {
  await seed(page);
  await page.goto(PROD);
  await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
  await page.waitForFunction(async () => {
    await navigator.serviceWorker.ready;
    return !!navigator.serviceWorker.controller;
  });
}

/**
 * A new deployment for this context only: the test server (e2e/support/prod-server.mjs) then serves `sw.js` changed by one
 * byte, and the browser installs it as a new version. (Playwright's routing does not see the worker's own script.)
 */
async function deployNewVersion(context: BrowserContext, tag: string): Promise<void> {
  await context.addCookies([{ name: 'lgd-sw', value: tag, url: PROD }]);
}

const band = (page: Page) => page.locator('.rcv.open').filter({ hasText: '新しい版があります' });

test.describe('PWA', () => {

  test('マニフェストとアイコンが配信され、ページから指されている', async ({ page, request }) => {
    await page.goto(PROD);
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    const res = await request.get(new URL(href ?? '', PROD).href);
    expect(res.ok()).toBe(true);
    const m = await res.json() as { name: string; short_name: string; display: string; start_url: string; scope: string; background_color: string; theme_color: string; icons: { src: string; sizes: string; purpose: string }[] };
    expect(m).toMatchObject({ name: 'リキッドグラス・ダッシュボード', short_name: 'ダッシュボード', display: 'standalone', start_url: './', scope: './', background_color: '#0d1117', theme_color: '#0d1117' });
    for (const size of ['192x192', '512x512']) {
      for (const purpose of ['any', 'maskable']) {
        const icon = m.icons.find(i => i.sizes === size && i.purpose === purpose);
        expect(icon, size + ' ' + purpose).toBeTruthy();
        const r = await request.get(new URL(icon!.src, new URL(href ?? '', PROD)).href);
        expect(r.headers()['content-type']).toContain('image/png');
      }
    }
  });

  test('一度開いたら、オフラインでも開ける（まだ読んでいない部品も、置かずに使うで開ける）', async ({ page, context }) => {
    await openInstalled(page);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
    await expect(page.locator('.offp.open')).toBeVisible();
    await page.locator('.nav button[aria-label^="ウィジェット一覧"]').click();
    await page.locator('.sheet.open[aria-label="ウィジェット一覧"]').getByRole('button', { name: 'ウィジェットを追加' }).click();
    await page.locator('.sheet.open[aria-label="ウィジェットを追加"]').getByRole('button', { name: '電卓を置かずに使う' }).click();
    await expect(page.locator('.tmpbar.open')).toBeVisible();
    await expect(page.getByRole('button', { name: '7', exact: true }).first()).toBeVisible();
    await context.setOffline(false);
  });

  test('新しい版: 帯で知らせ、勝手に再読み込みしない。「再読み込み」で入れ替え、「新しい版にしました」', async ({ page, context }) => {
    await openInstalled(page);
    await page.evaluate(() => { (window as Window & { lgdMark?: number }).lgdMark = 1; });
    await deployNewVersion(context, 'v2');
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
    await expect(band(page)).toBeVisible();
    // Not reloaded by itself, and the old version still controls the page.
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as Window & { lgdMark?: number }).lgdMark)).toBe(1);
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await band(page).getByRole('button', { name: '再読み込み' }).click();
    await expect(page.locator('.toast').filter({ hasText: '新しい版にしました' })).toBeVisible();
    expect(await page.evaluate(() => (window as Window & { lgdMark?: number }).lgdMark)).toBeUndefined();
    await expect(band(page)).toHaveCount(0);
    // The new one is active now: no version waits.
    expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting)).toBe(false);
  });

  test('新しい版: 「あとで」はその起動の間は出さない。別のタブが入れ替えたら、このタブにも帯が出る', async ({ page, context }) => {
    await openInstalled(page);
    const other = await context.newPage();
    await other.goto(PROD);
    await expect(other.locator('.w[data-w="todo"]')).toBeVisible();
    await deployNewVersion(context, 'v3');
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
    await expect(band(page)).toBeVisible();
    await expect(band(other)).toBeVisible();
    await band(page).getByRole('button', { name: 'あとで' }).click();
    await expect(band(page)).toHaveCount(0);
    await expect(page.locator('.toast').filter({ hasText: '次に開いたときに新しい版になります' })).toBeVisible();
    await page.evaluate(() => { (window as Window & { lgdMark?: number }).lgdMark = 1; });
    // The other tab takes the new version: it reloads, this one does not (and its band stays hidden for this launch).
    await band(other).getByRole('button', { name: '再読み込み' }).click();
    await expect(other.locator('.toast').filter({ hasText: '新しい版にしました' })).toBeVisible();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as Window & { lgdMark?: number }).lgdMark)).toBe(1);
    await expect(band(page)).toHaveCount(0);
  });
});
