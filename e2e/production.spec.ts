import { expect, test } from '@playwright/test';
import { PRIV_DEFAULT, REGISTRY } from '../src/app/registry/registry';

/**
 * 人間確認と公開の条件 (docs/lgd/development-flow.md 5章, review #9): プロトタイプ専用の機能が本番ビルドに出ないこと。
 * Runs against the production build that playwright.config.ts serves on :4191 (`npm run build` and e2e/support/prod-server.mjs); another
 * build can be named with `LGD_PROD_URL`.
 */
const PROD = process.env.LGD_PROD_URL ?? 'http://127.0.0.1:4191/';
test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });

test('production build has no prototype-only features (表示テスト, すべて並べる, 傘のサンプル, dev hooks)', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('lgd.v1:global', JSON.stringify({ v: 1, tourDone: true })); });
  await page.goto(PROD);
  await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
  expect(await page.evaluate(() => ['__lgdDash', '__lgdOverlays'].filter(k => k in window))).toEqual([]);
  await page.locator('.nav button[aria-label="全体の設定"]').click();
  const gs = page.locator('.sheet.open[aria-label="全体の設定"]');
  await expect(gs).toBeVisible();
  await expect(gs.getByText('表示テスト')).toHaveCount(0);
  await expect(gs.getByRole('button', { name: 'すべて並べる' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('.nav button[aria-label="ウィジェットを編集"]').click();
  await page.locator('.w[data-wid="rain"]').click();
  const ws = page.locator('.sheet.open[aria-label="ウィジェットの設定"]');
  await expect(ws).toBeVisible();
  await expect(ws.getByText('サンプル')).toHaveCount(0);
});

test('production build ignores the dev-only ?lgd-pending switch (every kind stays implemented)', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('lgd.v1:global', JSON.stringify({ v: 1, tourDone: true })); });
  await page.goto(PROD + '?lgd-pending=todo');
  const todo = page.locator('.w[data-wid="todo"]');
  await expect(todo).toBeVisible();
  await expect(todo.getByRole('group', { name: '準備中です' })).toHaveCount(0);
});

const KINDS = Object.keys(REGISTRY);
/** Every kind on one board (the export's shape); `gs` = 全体の設定. */
const allPlaced = (gs: Record<string, unknown> = {}): string => JSON.stringify({
  v: 1, tourDone: true, gs, groups: [{ id: 'g0', n: 'ボード 1' }], order: KINDS, off: {}, place: Object.fromEntries(KINDS.map(k => [k, 'g0'])),
});

test('公開の条件 1・3: 51種すべてが「準備中」なしで出る。置いて開いただけでは外へ通信せず、見本の外部の情報には未接続の輪が付く', async ({ page, context }) => {
  const outside: string[] = [];
  context.on('request', r => { if (/^(https?|wss?):/.test(r.url()) && !r.url().startsWith(PROD)) outside.push(r.url()); });
  await page.addInitScript((g) => { localStorage.setItem('lgd.v1:global', g); }, allPlaced());
  await page.goto(PROD);
  await expect(page.locator('.w[data-wid]')).toHaveCount(KINDS.length);
  await expect(page.getByRole('group', { name: '準備中です' })).toHaveCount(0);
  for (const k of ['weather', 'rain', 'rss', 'github', 'today']) await expect(page.locator(`.w[data-wid="${k}"] .cdot`), k).toHaveCount(1);
  expect(outside).toEqual([]);
});

test('公開の条件 4: 「中身を隠す」がオンなら、既定で隠す種類はどれも中身を描かない', async ({ page }) => {
  await page.addInitScript((g) => { localStorage.setItem('lgd.v1:global', g); }, allPlaced({ veil: true }));
  await page.goto(PROD);
  await expect(page.locator('.w[data-wid]')).toHaveCount(KINDS.length);
  for (const k of PRIV_DEFAULT) {
    const w = page.locator(`.w[data-wid="${k}"]`);
    await expect(w, k).toHaveClass(/\bveil\b/);
    await expect(w.locator('.in').filter({ visible: true }), k).toHaveCount(0);
  }
});

test('置き場所（Cloudflare Pages）の振る舞い: 無いファイルは 404、ヘッダーが付き、_headers は配信しない', async ({ request }) => {
  const page = await request.get(PROD);
  expect(page.headers()).toMatchObject({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'content-security-policy': "frame-ancestors 'self'", 'x-robots-tag': 'noindex' });
  // Not the page with 200: the Service Worker would keep it as the script (docs/lgd/deploy.md).
  expect((await request.get(new URL('assets/lgd-no-such-file.js', PROD).href)).status()).toBe(404);
  expect((await request.get(new URL('_headers', PROD).href)).status()).toBe(404);
});
