import { expect, test, type Page } from '@playwright/test';
import { seedPeer } from './support/share-peer';

/**
 * ブラウザとスマホの「戻る」（P3b、仕様書 7章「重なりと戻り先」、実装ガイド 9章「画面の行き来」）と、確認ダイアログの
 * <dialog>（showModal）。戻るは開いているいちばん上の1枚だけを閉じ、何か開いている間はページを離れない。画面上で閉じたときは
 * 積んだ履歴も戻して、開いている層の数と履歴の数をそろえる。
 */
const T0 = new Date('2026-11-19T10:24:36+09:00');

async function open(page: Page): Promise<void> {
  await page.clock.setFixedTime(T0);
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('lgd.v1:global', JSON.stringify({ tourDone: true }));
      sessionStorage.setItem('seeded', '1');
    }
  });
  await page.goto('/');
  await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
}

/** The layer level of the current history entry (0: the page itself). */
const level = (page: Page): Promise<number> => page.evaluate(() => {
  const s = history.state as { lgdBack?: number } | null;
  return s?.lgdBack ?? 0;
});
const sheet = (page: Page, name: string) => page.locator(`.sheet.open[aria-label="${name}"]`);
const gear = (page: Page) => page.locator('.nav button[aria-label="全体の設定"]');

async function openHelp(page: Page): Promise<void> {
  await gear(page).click();
  await sheet(page, '全体の設定').getByRole('button', { name: '操作ヒント' }).click();
  await expect(sheet(page, '操作ヒント')).toBeVisible();
  await expect.poll(() => level(page)).toBe(2);
}

test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });

test('戻るは1枚ずつ閉じ、ページを離れない。閉じきったらフォーカスは開いたボタンへ', async ({ page }) => {
  await open(page);
  const url = page.url().split('#')[0];
  await openHelp(page);
  await page.goBack();
  await expect(sheet(page, '操作ヒント')).toBeHidden();
  await expect(sheet(page, '全体の設定')).toBeVisible();
  expect(await level(page)).toBe(1);
  await page.goBack();
  await expect(sheet(page, '全体の設定')).toBeHidden();
  await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
  // Still this page (the hash names the screen shown, `#p=1`).
  expect(page.url().split('#')[0]).toBe(url);
  expect(page.url()).toMatch(/#p=1$/);
  expect(await level(page)).toBe(0);
  await expect(gear(page)).toBeFocused();
});

test('最初の案内は、利用者が何かするまで履歴に積まない（Chrome は操作なしに積んだ履歴を戻るで飛ばす）。積んだあとの戻るはスキップ扱い', async ({ page }) => {
  await page.clock.setFixedTime(T0);
  await page.goto('/');
  const tour = page.locator('.tcard.open');
  await expect(tour).toBeVisible();
  const len = await page.evaluate(() => history.length);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => history.length)).toBe(len);
  expect(await level(page)).toBe(0);
  await page.keyboard.press('Tab'); // the first user action: the tour stays open and is pushed now
  await expect.poll(() => level(page)).toBe(1);
  await expect(tour).toBeVisible();
  await page.goBack();
  await expect(tour).toBeHidden();
  expect(await level(page)).toBe(0);
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('lgd.v1:global') ?? '{}') as { tourDone?: boolean }).tourDone)).toBe(true);
});

test('画面上の「‹ 設定」で閉じても数がそろい、次の戻るで親のシートが閉じる', async ({ page }) => {
  await open(page);
  await openHelp(page);
  await sheet(page, '操作ヒント').locator('.bk').click();
  await expect(sheet(page, '全体の設定')).toBeVisible();
  await expect.poll(() => level(page)).toBe(1);
  await page.goBack();
  await expect(sheet(page, '全体の設定')).toBeHidden();
  await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
  expect(await level(page)).toBe(0);
});

test('× は2枚まとめて閉じ、履歴も2件戻す。進むで開き直さない', async ({ page }) => {
  await open(page);
  await openHelp(page);
  await sheet(page, '操作ヒント').getByRole('button', { name: '閉じる' }).click();
  await expect(sheet(page, '操作ヒント')).toBeHidden();
  await expect(sheet(page, '全体の設定')).toBeHidden();
  await expect.poll(() => level(page)).toBe(0);
  // Forward lands on an entry whose sheet is gone: it goes back again and nothing opens.
  await page.goForward();
  await expect.poll(() => level(page)).toBe(0);
  await expect(page.locator('.sheet.open')).toHaveCount(0);
});

test('Esc で閉じても履歴が戻る（キーボードと戻る操作が同じ数え方）', async ({ page }) => {
  await open(page);
  await gear(page).click();
  await expect.poll(() => level(page)).toBe(1);
  await page.keyboard.press('Escape');
  await expect(sheet(page, '全体の設定')).toBeHidden();
  await expect.poll(() => level(page)).toBe(0);
});

test('編集モードも1段: 戻るで通常のボードへ', async ({ page }) => {
  await open(page);
  await page.locator('.dash').press('e');
  await expect(page.locator('.dash.edit')).toBeVisible();
  await expect.poll(() => level(page)).toBe(1);
  await page.goBack();
  await expect(page.locator('.dash.edit')).toHaveCount(0);
  await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
});

test('その他メニュー: 戻るで閉じ、フォーカスは開いたウィジェットへ', async ({ page, isMobile }) => {
  test.skip(isMobile, '長押しの経路は表示テストで見ている');
  await open(page);
  const todo = page.locator('.w[data-w="todo"]');
  await todo.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'ボードから外す' })).toBeVisible();
  await expect.poll(() => level(page)).toBe(1);
  await page.goBack();
  await expect(page.locator('.mnu')).toBeHidden();
  await expect(todo).toBeVisible();
  expect(await level(page)).toBe(0);
});

test.describe('確認ダイアログ（<dialog> と showModal）', () => {
  async function openDialog(page: Page) {
    await open(page);
    // A paired device (P4g: the list has only real pairs), for its 「解除」 confirmation.
    await seedPeer(page, 'iPhone');
    await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
    await gear(page).click();
    await sheet(page, '全体の設定').getByRole('button', { name: '端末をつなぐ' }).click();
    const devices = sheet(page, '端末をつなぐ');
    await expect(devices).toBeVisible();
    const unpair = devices.getByRole('button', { name: '解除' }).first();
    await unpair.click();
    const dlg = page.locator('dialog.dlg.open');
    await expect(dlg).toBeVisible();
    return { devices, unpair, dlg };
  }

  test('モーダルで開き、キャンセルにフォーカス。背後は操作できない', async ({ page }) => {
    const { dlg } = await openDialog(page);
    expect(await dlg.evaluate(el => el.matches(':modal'))).toBe(true);
    await expect(dlg.getByRole('button', { name: 'キャンセル' })).toBeFocused();
    await expect(page.getByRole('alertdialog')).toHaveAccessibleName(/接続を解除しますか/);
    // Tab stays inside the dialog.
    await page.keyboard.press('Tab');
    await expect(dlg.getByRole('button', { name: '解除する' })).toBeFocused();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('dialog.dlg') || document.activeElement === document.body)).toBe(true);
    // Nothing behind takes a press: the point over the bottom bar's gear hits the dialog's backdrop (the <dialog> itself).
    const hit = await page.evaluate(() => {
      const b = document.querySelector('.nav button[aria-label="全体の設定"]')?.getBoundingClientRect();
      return b ? document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.tagName ?? '' : 'no gear';
    });
    expect(hit).toBe('DIALOG');
  });

  test('戻るはキャンセル扱いで閉じ、シートは開いたまま。フォーカスは「解除」へ', async ({ page }) => {
    const { devices, unpair, dlg } = await openDialog(page);
    await expect.poll(() => level(page)).toBe(3);
    await page.goBack();
    await expect(dlg).toBeHidden();
    await expect(page.locator('.toast')).toContainText('キャンセルしました');
    await expect(devices).toBeVisible();
    await expect(unpair).toBeFocused();
    expect(await level(page)).toBe(2);
  });

  test('Esc と暗幕のタップでもキャンセル。履歴の数もそろう', async ({ page }) => {
    const { devices, unpair, dlg } = await openDialog(page);
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    await expect(devices).toBeVisible();
    await expect(unpair).toBeFocused();
    await expect.poll(() => level(page)).toBe(2);
    await unpair.click();
    await expect(dlg).toBeVisible();
    await page.mouse.click(8, 8);
    await expect(dlg).toBeHidden();
    await expect(devices).toBeVisible();
    await expect.poll(() => level(page)).toBe(2);
  });
});
