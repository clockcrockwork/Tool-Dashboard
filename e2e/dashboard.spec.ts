import { expect, test, type Page } from '@playwright/test';

/** Flows from 仕様書 2章・5章・7章. Time is fixed so the clock and sample data are stable. */
const T0 = new Date('2026-11-19T10:24:36+09:00');

async function open(page: Page, seed: Record<string, unknown> | null = { tourDone: true }): Promise<void> {
  await page.clock.setFixedTime(T0);
  if (seed) {
    await page.addInitScript(s => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('lgd.v1:global', s);
        sessionStorage.setItem('seeded', '1');
      }
    }, JSON.stringify(seed));
  }
  await page.goto('/');
  await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
}

test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });

test('first open shows the 5-step tour; skipping is remembered', async ({ page }) => {
  await open(page, null);
  const card = page.locator('.tcard.open');
  await expect(card).toBeVisible();
  await expect(card).toContainText('1 / 5');
  await card.getByRole('button', { name: 'スキップ' }).click();
  await expect(card).toBeHidden();
  await page.reload();
  await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
  await expect(page.locator('.tcard.open')).toBeHidden();
});

test('global settings sheet opens from the bottom bar and closes with Escape', async ({ page }) => {
  await open(page);
  const gear = page.locator('.nav button[aria-label="全体の設定"]');
  await gear.click();
  const sheet = page.locator('.sheet.open[aria-label="全体の設定"]');
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});

test('child sheet goes back to its parent (操作ヒント → 設定)', async ({ page }) => {
  await open(page);
  await page.locator('.nav button[aria-label="全体の設定"]').click();
  await page.locator('.sheet.open[aria-label="全体の設定"]').getByRole('button', { name: '操作ヒント' }).click();
  const help = page.locator('.sheet.open[aria-label="操作ヒント"]');
  await expect(help).toBeVisible();
  await help.locator('.bk').click();
  await expect(page.locator('.sheet.open[aria-label="全体の設定"]')).toBeVisible();
});

test('removing a widget from the board can be undone from the toast', async ({ page, isMobile }) => {
  test.skip(isMobile, 'long-press path is covered by the visual test');
  await open(page);
  await page.locator('.w[data-w="todo"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'ボードから外す' }).click();
  await expect(page.locator('.w[data-w="todo"]')).toHaveCount(0);
  await page.locator('.toast').getByRole('button', { name: '元に戻す' }).click();
  await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
});

test('TODO changes are saved and survive a reload', async ({ page }) => {
  await open(page);
  const row = page.locator('.w[data-w="todo"] .todo', { hasText: 'メール返信' });
  await expect(row).toHaveAttribute('aria-pressed', 'false');
  await row.click();
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.locator('.w[data-w="todo"] .todo', { hasText: 'メール返信' })).toHaveAttribute('aria-pressed', 'true');
});

test('single-key shortcuts open the index and edit mode (仕様書 2章「画面切替の手段」)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard shortcuts are a desktop path');
  await open(page);
  // Mouse devices focus the search box right after opening (仕様書 2章); wait for it so it cannot steal focus later.
  await expect(page.locator('.w[data-w="search"] input')).toBeFocused();
  await page.locator('.dash').focus();
  await page.keyboard.press('/');
  await expect(page.locator('.sheet.open[aria-label="ウィジェット一覧"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.dash').focus();
  await page.keyboard.press('e');
  await expect(page.locator('.dash.edit')).toHaveCount(1);
  await expect(page.locator('.epill.open')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.dash.edit')).toHaveCount(0);
});

test('catalog search ignores kana and width differences (仕様書 2章「ウィジェットを探す」)', async ({ page }) => {
  await open(page);
  await page.locator('.nav button[aria-label="ウィジェットを編集"]').click();
  await page.locator('.nav .ebar').getByRole('button', { name: 'ウィジェット' }).click();
  const add = page.locator('.sheet.open[aria-label="ウィジェットを追加"]');
  await expect(add).toBeVisible();
  await add.locator('input').first().fill('デンタク');
  await expect(add).toContainText('電卓');
  await expect(add).not.toContainText('ストップウォッチ');
});

test('screens move with the bottom bar arrows on a phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'one board fits one screen on desktop');
  await open(page);
  const dots = page.locator('.nav .dot');
  await expect(dots.nth(0)).toHaveAttribute('aria-current', 'page');
  await page.locator('.nav button[aria-label="次の画面"]').click();
  await expect(dots.nth(1)).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveURL(/#p=2$/);
  await page.locator('.nav button[aria-label="ホームへ"]').click();
  await expect(dots.nth(0)).toHaveAttribute('aria-current', 'page');
});

test('ファイルから読み込み: the picked file is read only after the confirmation (review 2026-12-04 #22)', async ({ page }) => {
  await open(page);
  const exported = JSON.stringify({
    format: 'lgd-dashboard', v: 1, at: T0.getTime(),
    global: { v: 1, gs: { acc: 4 } },
    widgets: { memo: { v: 1, dv: 1, cfg: {}, data: { text: '# ファイルのメモ', done: {} } } },
  });
  await page.locator('.nav button[aria-label="全体の設定"]').click();
  const sheet = page.locator('.sheet.open[aria-label="全体の設定"]');
  await sheet.getByRole('button', { name: 'データ' }).click();
  await sheet.locator('input[type=file]').setInputFiles({ name: 'dashboard.json', mimeType: 'application/json', buffer: Buffer.from(exported) });
  const dlg = page.locator('.dlg.open');
  await expect(dlg).toContainText('読み込んで置き換えますか');
  await expect(dlg).toContainText('2026/11/19 10:24に書き出したデータ');
  await dlg.getByRole('button', { name: 'キャンセル' }).click();
  await expect(dlg).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('lgd.v1:w:memo') ?? '')).not.toContain('ファイルのメモ');

  await sheet.locator('input[type=file]').setInputFiles({ name: 'dashboard.json', mimeType: 'application/json', buffer: Buffer.from(exported) });
  await dlg.getByRole('button', { name: '置き換える' }).click();
  await expect(page.locator('.toast').filter({ hasText: '読み込みました' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lgd.v1:w:memo') ?? '')).toContain('ファイルのメモ');
});

test('スマホの横向き（高さ 360px）でも下部バーが画面の中に出る (review 2026-12-08 #22)', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a phone turned sideways');
  await page.setViewportSize({ width: 800, height: 360 });
  await open(page);
  const nav = await page.locator('.nav').boundingBox();
  expect(nav).not.toBeNull();
  expect(nav && nav.y >= 0 && nav.y + nav.height <= 360).toBe(true);
  // The page itself does not scroll (only the board does).
  expect(await page.evaluate(() => document.scrollingElement?.scrollHeight ?? 0)).toBeLessThanOrEqual(360);
  await page.locator('.nav button[aria-label="全体の設定"]').click();
  await expect(page.locator('.sheet.open[aria-label="全体の設定"]')).toBeVisible();
});

test('横向きの左右の切り欠きを避ける: ボードの面・ウィジェット・シートが内側に入る (P3f-2)', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a phone turned sideways');
  await page.setViewportSize({ width: 800, height: 360 });
  await open(page);
  // env(safe-area-inset-*) cannot be set in a test browser; the insets are read through --sal / --sar on .dash.
  await page.addStyleTag({ content: '.dash{--sal:47px;--sar:47px}' });
  const inside = async (sel: string): Promise<void> => {
    await expect.poll(async () => {
      const boxes = await page.locator(sel).evaluateAll(els => els.map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.right > 0 && r.left < 753) // the next screen starts at 753
        .map(r => ({ l: Math.round(r.left), r: Math.round(r.right) })));
      return boxes.length > 0 && boxes.every(({ l, r }) => l >= 47 && r <= 753);
    }, { message: sel }).toBe(true);
  };
  await expect.poll(() => page.locator('.pages').evaluate(e => [e.getBoundingClientRect().left, e.clientWidth])).toEqual([47, 706]);
  await inside('.pages .w');
  await inside('.nav');
  await page.locator('.nav button[aria-label="全体の設定"]').click();
  await expect(page.locator('.sheet.open[aria-label="全体の設定"]')).toBeVisible();
  await inside('.sheet.open');
});

test('クイックリンクの設定欄は、開くときと同じ判定で URL を確かめる (review 2026-12-08 #22)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the settings path (right click) is the same on a phone');
  await open(page);
  await page.locator('.w[data-w="links"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '設定' }).click();
  const sheet = page.locator('.sheet.open[aria-label="ウィジェットの設定"]');
  const url = sheet.getByRole('textbox', { name: 'リンク先のURL' }).first();
  const tell = async (v: string): Promise<string | null> => {
    await url.fill(v);
    await url.blur();
    return (await url.getAttribute('aria-invalid')) === 'true' ? await sheet.locator('.ferr').first().innerText() : null;
  };
  // Opens (full-width scheme and host, a path as typed, no scheme): no error.
  expect(await tell('ｈｔｔｐｓ：／／ｅｘａｍｐｌｅ．ｃｏｍ/㈱?q=①')).toBeNull();
  expect(await tell('example.com/docs')).toBeNull();
  // Does not open: the same reasons as the button.
  expect(await tell('javascript:alert(1)')).toContain('https://');
  expect(await tell('user@example.com')).toContain('メールアドレス');
});


test('読めない保存データがあるあいだ、保存の状態が出たままになる (利用者の決定 2026-12-08 「保存エラー」)', async ({ page }) => {
  // A memo saved by a newer version (dv 9): this version keeps it and does not write over it.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seededLocked')) {
      localStorage.setItem('lgd.v1:w:memo', JSON.stringify({ v: 1, dv: 9, cfg: {}, data: { text: 'newer' } }));
      sessionStorage.setItem('seededLocked', '1');
    }
  });
  await open(page);
  const band = page.locator('.offp.savep[data-save="locked"]');
  await expect(band).toBeVisible();
  await expect(band).toContainText('この版で読めない保存データがあります');
  // The first toast goes away; the band stays (the problem has not gone).
  await page.clock.runFor(30_000);
  await expect(page.locator('.toast', { hasText: '上書きせずに残しています' })).toHaveCount(0);
  await expect(band).toBeVisible();
  await expect(band.getByRole('button', { name: 'ファイルに保存' })).toBeVisible();
  await expect(page.locator('.offp.savep[data-save="failing"]')).toBeHidden();
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('lgd.v1:w:memo') ?? '{}')).dv).toBe(9);
  // 「しまう」: the band goes, a mark stays in the bottom bar and brings it back.
  const mark = page.getByRole('button', { name: '保存の問題を表示' });
  await expect(mark).toHaveCount(0);
  await band.getByRole('button', { name: /^しまう/ }).click();
  await expect(band).toBeHidden();
  await page.clock.runFor(30_000);
  await expect(mark).toBeVisible();
  await mark.click();
  await expect(band).toBeVisible();
  await expect(mark).toHaveCount(0);
});
