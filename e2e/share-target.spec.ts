import { expect, test, type Page } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';

/**
 * P4g 共有の受け口（Web Share Target、docs/lgd/p4.md）: ほかのアプリの「共有」からこのダッシュボードを選ぶと、Service Worker が
 * 題・文・URL・画像を受け取り、ページが入れ先（受け渡しで送る／メモに入れる／キャンセル）を聞く。Service Worker は本番のビルド
 * だけなので、playwright.config.ts が出している本番のビルドに対して回す（e2e/pwa.spec.ts と同じ、プロジェクトごとの配信先）。
 * 共有シートそのものは開けないので、同じ形の POST（multipart）をページのフォームから送る。
 */
const BASE = new URL(process.env.LGD_PROD_URL ?? 'http://127.0.0.1:4191/');
const PROJECTS = ['desktop-chromium', 'mobile-chromium', 'mobile-webkit'];
function prodUrl(): string {
  const u = new URL(BASE.href);
  u.port = String(Number(BASE.port) + 1 + Math.max(0, PROJECTS.indexOf(test.info().project.name)));
  return u.href;
}
test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP', serviceWorkers: 'allow' });

const board = JSON.stringify({
  v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: Object.keys(REGISTRY),
  off: Object.fromEntries(Object.keys(REGISTRY).filter(k => k !== 'share' && k !== 'memo').map(k => [k, true])),
  place: { share: 'g0', memo: 'g0' },
});

async function installed(page: Page, prod: string): Promise<void> {
  await page.addInitScript((g) => { if (!localStorage.getItem('lgd.v1:global')) localStorage.setItem('lgd.v1:global', g); }, board);
  await page.goto(prod);
  await expect(page.locator('.w[data-w="share"]')).toBeVisible();
  await page.waitForFunction(async () => { await navigator.serviceWorker.ready; return !!navigator.serviceWorker.controller; });
}

/**
 * What the share sheet sends (manifest `share_target`): a POST of a multipart form to ./share-target. The image goes through a real
 * file input (`setInputFiles`), as a file a person picked.
 */
async function shareIn(page: Page, fields: Record<string, string>, image?: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
  await page.evaluate((f) => {
    const form = document.createElement('form');
    form.method = 'post';
    form.enctype = 'multipart/form-data';
    form.action = 'share-target';
    for (const [k, v] of Object.entries(f)) {
      const i = document.createElement('input');
      i.name = k;
      i.value = v;
      form.append(i);
    }
    const file = document.createElement('input');
    file.type = 'file';
    file.name = 'image';
    file.id = 'st-image';
    const go = document.createElement('button');
    go.type = 'submit';
    go.id = 'st-go';
    go.textContent = 'go';
    form.append(file, go);
    document.body.append(form);
  }, fields);
  if (image) await page.setInputFiles('#st-image', image);
  await page.locator('#st-go').dispatchEvent('click');
}

test('共有された URL: 入れ先を聞き、「受け渡しで送る」で入力欄に入る。アドレスから ?share-target を外す', async ({ page }) => {
  const prod = prodUrl();
  await installed(page, prod);
  await shareIn(page, { title: 'カレーの作り方', text: '', url: 'https://example.com/recipe/curry' });
  const dlg = page.locator('.dlg.open');
  await expect(dlg).toContainText('共有されたものをどこに入れますか？');
  await expect(dlg).toContainText('カレーの作り方');
  await expect(dlg).toContainText('https://example.com/recipe/');
  await expect(page).toHaveURL(prod);
  await dlg.getByRole('button', { name: '受け渡しで送る' }).click();
  await expect(page.locator('.w[data-w="share"]').getByRole('textbox', { name: '送る文やURL' })).toHaveValue('カレーの作り方\nhttps://example.com/recipe/curry');
  // Read once: opening the page again asks nothing.
  await page.reload();
  await expect(page.locator('.w[data-w="share"]')).toBeVisible();
  await expect(dlg).toHaveCount(0);
});

test('共有された文を「メモに入れる」', async ({ page }) => {
  const prod = prodUrl();
  await installed(page, prod);
  await shareIn(page, { title: '', text: '牛乳を買う', url: '' });
  const dlg = page.locator('.dlg.open');
  await dlg.getByRole('button', { name: 'メモに入れる' }).click();
  await expect(page.locator('.w[data-w="memo"] textarea')).toHaveValue(/牛乳を買う$/);
  await expect(page.locator('.toast').filter({ hasText: 'の末尾に追加しました' })).toBeVisible();
});

test('共有された画像: メモの選択は出ない。キャンセルで何もしない', async ({ page, browserName }) => {
  const prod = prodUrl();
  await installed(page, prod);
  const dlg = page.locator('.dlg.open');
  // A 1×1 PNG.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4//8/AAX+Av6nNYGEAAAAAElFTkSuQmCC', 'base64');
  await shareIn(page, { title: '', text: '', url: '' }, { name: '写真.png', mimeType: 'image/png', buffer: png });
  if (browserName === 'webkit') {
    // WebKit gives the Service Worker the form without its file (seen 2026-12-22); Safari does not offer share targets at all.
    // What matters there: the page says it could not read it, and asks nothing.
    await expect(page.locator('.toast').filter({ hasText: '共有されたものを読めませんでした' })).toBeVisible();
    await expect(dlg).toHaveCount(0);
    return;
  }
  await expect(dlg).toContainText('画像「写真.png」');
  await expect(dlg.getByRole('button', { name: 'メモに入れる' })).toHaveCount(0);
  await dlg.getByRole('button', { name: 'キャンセル' }).click();
  await expect(dlg).toHaveCount(0);
});
