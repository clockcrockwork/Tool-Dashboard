import { expect, test, type BrowserContext, type Page } from '@playwright/test';

/**
 * PWA（P3c、実装ガイド 7.2, docs/lgd/p3.md「P3c PWA」）: オフラインで開ける。新しい版があるときに帯で知らせ、利用者の操作で
 * 入れ替える（勝手に再読み込みしない）。Service Worker は本番のビルドだけなので、playwright.config.ts が :4191 で出している
 * 本番のビルド（`LGD_PROD_URL` で別のものも指せる）に対して、Chromium（PC・スマホ）と WebKit（スマホ）で回す。
 */
const BASE = new URL(process.env.LGD_PROD_URL ?? 'http://127.0.0.1:4191/');
/**
 * Each project has its own port of the test server (its own 「deployment」, e2e/support/prod-server.mjs): the next three.
 * The tests of one project share that deployment, so they must run one after another: keep this file out of
 * `fullyParallel`, and run `--repeat-each` with `--workers 1` (copies of a test on two workers redeploy under each other).
 */
const PROJECTS = ['desktop-chromium', 'mobile-chromium', 'mobile-webkit'];
function prodUrl(): string {
  const u = new URL(BASE.href);
  u.port = String(Number(BASE.port) + 1 + Math.max(0, PROJECTS.indexOf(test.info().project.name)));
  return u.href;
}
let PROD = BASE.href;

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
 * A new deployment on this project's port (e2e/support/prod-server.mjs): `sw.js` then has another version, and the browser
 * installs it as a new one. (Playwright's routing does not see the worker's own script.)
 */
async function deployNewVersion(context: BrowserContext, tag: string): Promise<void> {
  const res = await context.request.get(new URL('__lgd-deploy?tag=' + tag, PROD).href);
  expect(res.status()).toBe(204);
}

const band = (page: Page) => page.locator('.rcv.open').filter({ hasText: '新しい版があります' });

test.describe('PWA', () => {
  // Every test starts from the build as it is.
  test.beforeEach(async ({ context }) => {
    PROD = prodUrl();
    await deployNewVersion(context, '');
  });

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

  test('ローカルAIの部品（約16MB）は先に取らず、使ったときに残す（P4f）', async ({ page }) => {
    await openInstalled(page);
    const state = (): Promise<{ app: string[]; ai: string[] }> => page.evaluate(async () => {
      const names = (await caches.keys()).filter(k => k.startsWith('lgd-app-'));
      const app = (await Promise.all(names.map(async n => (await (await caches.open(n)).keys()).map(r => r.url)))).flat();
      const ai = (await caches.has('lgd-ai')) ? (await (await caches.open('lgd-ai')).keys()).map(r => r.url) : [];
      return { app: app.map(u => new URL(u).pathname), ai: ai.map(u => new URL(u).pathname) };
    });
    const before = await state();
    expect(before.app.some(p => p.endsWith('.js'))).toBe(true);
    expect(before.app.filter(p => /\/assets\/ai-/.test(p))).toEqual([]);
    expect(before.ai).toEqual([]);
    // The worker's script is named in the sw.js list; asking for it (as preparing the AI does) keeps it.
    const sw = await (await page.request.get(new URL('sw.js', PROD).href)).text();
    const worker = /assets\/ai-gpu-worker-[\w-]+\.js/.exec(sw)?.[0];
    expect(worker).toBeTruthy();
    expect(sw).toMatch(/assets\/ai-wllama-[\w-]+\.wasm/);
    await page.evaluate(async (u) => { await fetch(u); }, new URL(worker ?? '', PROD).href);
    await expect.poll(async () => (await state()).ai).toEqual([new URL(worker ?? '', PROD).pathname]);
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

  test('入れ替わるたびに、その版と1つ前の版のキャッシュだけが残る', async ({ page, context }) => {
    await openInstalled(page);
    const apps = (): Promise<string[]> => page.evaluate(async () => (await caches.keys()).filter(k => k.startsWith('lgd-app-')));
    const [first] = await apps();
    expect(first).toBeTruthy();
    for (const tag of ['b', 'c']) {
      // 前の周のトーストが残っていると、下の確かめがそれで通ってしまう.
      await expect(page.locator('.toast').filter({ hasText: '新しい版にしました' })).toHaveCount(0);
      await deployNewVersion(context, tag);
      await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
      await band(page).getByRole('button', { name: '再読み込み' }).click();
      await expect(page.locator('.toast').filter({ hasText: '新しい版にしました' })).toBeVisible();
      await expect.poll(apps).toContain(first + '-' + tag);
    }
    await expect.poll(apps).toEqual([first + '-b', first + '-c']);
    // Still opens offline from the new version.
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
    await context.setOffline(false);
  });

  test('古い版の部品が読めなかったら（vite:preloadError）、「あとで」のあとでも帯を出し直す', async ({ page, context }) => {
    await openInstalled(page);
    await deployNewVersion(context, 'd');
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
    await band(page).getByRole('button', { name: 'あとで' }).click();
    await expect(band(page)).toHaveCount(0);
    // Some time later (the toast of 「あとで」 is gone; on a phone it sits over the band). The pointer leaves the toast, which
    // stays while hovered.
    await page.mouse.move(5, 300);
    await expect(page.locator('.toast').filter({ hasText: '次に開いたときに新しい版になります' })).toHaveCount(0, { timeout: 10_000 });
    // The part being opened is the one that fails: the front view opens (empty, in the real case) with its scrim.
    await page.locator('.nav button[aria-label^="ウィジェット一覧"]').click();
    await page.locator('.sheet.open[aria-label="ウィジェット一覧"]').getByRole('button', { name: 'ウィジェットを追加' }).click();
    await page.locator('.sheet.open[aria-label="ウィジェットを追加"]').getByRole('button', { name: '電卓を置かずに使う' }).click();
    await expect(page.locator('.tmpbar.open')).toBeVisible();
    // What Vite fires when a lazy part of this (old) version cannot be loaded.
    await page.evaluate(() => { window.dispatchEvent(new Event('vite:preloadError')); });
    await expect(band(page)).toBeVisible();
    // The failed front view is closed, so the first tap on the band reaches it.
    await expect(page.locator('.tmpbar.open')).toHaveCount(0);
    await expect(page.locator('.scrim.open')).toHaveCount(0);
    await expect(page.locator('.sscrim.open')).toHaveCount(0);
    await band(page).getByRole('button', { name: '再読み込み' }).click();
    await expect(page.locator('.toast').filter({ hasText: '新しい版にしました' })).toBeVisible();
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

  test('OS の通知: 設定パネルから許可して試せる。スマホは Service Worker から出し、押すと開いているアプリに戻る（ページを増やさない）', async ({ page, context, browserName, isMobile }) => {
    test.skip(browserName !== 'chromium', 'iPhone の WebKit（ブラウザ）には通知の仕組みが無い');
    await context.grantPermissions(['notifications'], { origin: new URL(PROD).origin });
    await page.addInitScript((g) => { localStorage.setItem('lgd.v1:global', g); }, JSON.stringify({ v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: ['alarm', 'todo'], off: {}, place: { alarm: 'g0', todo: 'g0' } }));
    await openInstalled(page);
    await page.locator('.nav button[aria-label="ウィジェットを編集"]').click();
    await page.locator('.w[data-wid="alarm"]').click();
    const sheet = page.locator('.sheet.open[aria-label="ウィジェットの設定"]');
    await sheet.getByRole('button', { name: '通知を試す' }).click();
    await expect(page.locator('.toast').filter({ hasText: '通知を1つ出しました' })).toBeVisible();
    const inWorker = () => page.evaluate(async () => ((await (await navigator.serviceWorker.getRegistration())?.getNotifications()) ?? []).map(n => n.title));
    // A PC shows it from the page as before.
    expect(await inWorker()).toEqual(isMobile ? ['通知のテスト'] : []);
    if (!isMobile) return;
    const worker = context.serviceWorkers().find(x => x.url().startsWith(new URL(PROD).origin));
    if (!worker) throw new Error('no service worker');
    await worker.evaluate(async () => {
      // The worker's own globals (not the page's types).
      const sw = globalThis as unknown as { registration: ServiceWorkerRegistration; dispatchEvent: (e: Event) => void; NotificationEvent: new (t: string, o: { notification: Notification }) => Event };
      const [notification] = await sw.registration.getNotifications();
      if (notification) sw.dispatchEvent(new sw.NotificationEvent('notificationclick', { notification }));
    });
    await expect.poll(inWorker).toEqual([]);
    expect(context.pages()).toHaveLength(1);
  });

  test('OS の通知: 再読み込みの前に出した通知も、「中身を隠す」をオンにすると閉じる（レビュー 2026-12-24）', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'iPhone の WebKit（ブラウザ）には通知の仕組みが無い');
    await context.grantPermissions(['notifications'], { origin: new URL(PROD).origin });
    await page.addInitScript((g) => { localStorage.setItem('lgd.v1:global', g); }, JSON.stringify({ v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: ['agenda', 'todo'], off: {}, place: { agenda: 'g0', todo: 'g0' } }));
    await openInstalled(page);
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.showNotification('予定', { body: '14:00 レビュー', tag: 'lgd-agenda:agenda:1' }); });
    await page.reload();
    await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
    const left = () => page.evaluate(async () => ((await (await navigator.serviceWorker.getRegistration())?.getNotifications()) ?? []).length);
    expect(await left()).toBe(1);
    await page.getByRole('button', { name: /^ウィジェット一覧から移動/ }).click();
    await page.getByRole('button', { name: '中身を隠す' }).click();
    await expect.poll(left).toBe(0);
  });
});
