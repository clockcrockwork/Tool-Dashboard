import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * メニューとツールチップの出し方（P3f-2、src/app/shell/overlays/popover.ts）。popover が使えるブラウザでは最前面の層に出し、
 * anchor positioning も使えればボタンに CSS で付ける。使えないブラウザ（ここでは機能を消して真似る）では今までどおり
 * `.dash` の中に JS の位置で出す。どちらでも同じ場所に出ることを比べる。
 */
const T0 = new Date('2026-11-19T10:24:36+09:00');
test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });

/** popover と anchor positioning が無いブラウザを真似る（読み込みの前に消す）。 */
const NO_POPOVER = (): void => {
  delete (HTMLElement.prototype as Partial<HTMLElement>).showPopover;
  const orig = CSS.supports.bind(CSS);
  const sup = (a: string, b?: string): boolean => (b === undefined ? orig(a) : orig(a, b));
  CSS.supports = ((a: string, b?: string) => (/anchor|position-try/.test(a) ? false : b === undefined ? sup(a) : sup(a, b)));
};

async function open(page: Page, legacy = false): Promise<void> {
  await page.clock.setFixedTime(T0);
  // Measured at rest: the menu grows in over 0.2 s otherwise.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem('lgd.v1:global', JSON.stringify({ tourDone: true })); sessionStorage.setItem('seeded', '1'); }
  });
  if (legacy) await page.addInitScript(NO_POPOVER);
  await page.goto('/');
  await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
}

/** 同じ大きさの画面をもう一つ開く（機能を消した側）。 */
async function legacyPage(browser: Browser, page: Page): Promise<Page> {
  const vp = page.viewportSize();
  const ctx = await browser.newContext({ ...(vp ? { viewport: vp } : {}), locale: 'ja-JP', timezoneId: 'Asia/Tokyo', baseURL: new URL(page.url()).origin });
  const p = await ctx.newPage();
  await open(p, true);
  return p;
}

const box = (page: Page, sel: string): Promise<[number, number, number, number]> => page.locator(sel).evaluate(e => {
  const r = e.getBoundingClientRect();
  return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] as [number, number, number, number];
});
const popped = (page: Page, sel: string): Promise<boolean> => page.locator(sel).evaluate(e => e.matches(':popover-open'));

async function openSelect(page: Page): Promise<void> {
  await page.locator('.nav button[aria-label="全体の設定"]').click();
  await page.locator('.sheet.open .chip.sel').first().click();
  await expect(page.locator('.mnuw.open .mnu[role="listbox"]')).toBeVisible();
}

test('選択メニュー: 最前面に出てボタンに付き、閉じるとボタンへ戻る。使えないブラウザでも同じ場所に出る', async ({ page, browser }) => {
  await open(page);
  await openSelect(page);
  const btn = page.locator('.sheet.open .chip.sel').first();
  const docked = await page.locator('.mnu').evaluate(e => e.classList.contains('dock'));
  expect(await popped(page, '.mnu')).toBe(true);
  if (!docked) {
    // Placed by CSS at the button: no position written by JS.
    await expect(page.locator('.mnu')).toHaveClass(/\banc\b/);
    await expect(btn).toHaveAttribute('data-anc-mn', '');
    expect(await page.locator('.mnu').evaluate(e => e.style.left)).toBe('');
    const [, bt, , bh] = await box(page, '.sheet.open .chip.sel >> nth=0');
    const [ml, mt, , mh] = await box(page, '.mnu');
    expect(ml).toBeGreaterThanOrEqual(8);
    expect(Math.abs(mt - (bt + bh + 6)) <= 1 || Math.abs(mt + mh - (bt - 6)) <= 1).toBe(true);
  }
  const here = await box(page, '.mnu');

  const old = await legacyPage(browser, page);
  await openSelect(old);
  expect(await old.locator('.mnu').evaluate(e => e.hasAttribute('popover'))).toBe(false);
  expect(await box(old, '.mnu')).toEqual(here);
  await old.context().close();

  await page.keyboard.press('Escape');
  await expect(page.locator('.mnuw.open')).toHaveCount(0);
  await expect(btn).toBeFocused();
  await expect(btn).not.toHaveAttribute('data-anc-mn', '');
  expect(await page.locator('.mnu').evaluate(e => e.hasAttribute('popover'))).toBe(false);
});

test('その他メニューを押した場所に開く: 最前面に出て、位置は今までと同じ', async ({ page, browser, isMobile }) => {
  test.skip(isMobile, 'the long press is the same menu; the right click is the desktop path');
  await open(page);
  await page.locator('.w[data-w="todo"]').click({ button: 'right' });
  await expect(page.locator('.mnuw.open .mnu[role="menu"]')).toBeVisible();
  expect(await popped(page, '.mnu')).toBe(true);
  await expect(page.locator('.mnu')).not.toHaveClass(/\banc\b/);
  const here = await box(page, '.mnu');
  // A click outside only closes (the catcher `.mnuw` is still under the menu).
  await page.mouse.click(4, 4);
  await expect(page.locator('.mnuw.open')).toHaveCount(0);

  const old = await legacyPage(browser, page);
  await old.locator('.w[data-w="todo"]').click({ button: 'right' });
  await expect(old.locator('.mnuw.open .mnu')).toBeVisible();
  expect(await box(old, '.mnu')).toEqual(here);
  await old.context().close();
});

test('ツールチップ: ボタンに付いて最前面に出る。使えないブラウザでも同じ場所', async ({ page, browser, isMobile }) => {
  test.skip(isMobile, 'a hover shows it; a long press is the same tooltip');
  await open(page);
  const nav = page.locator('.nav button[aria-label="全体の設定"]');
  await nav.hover();
  await expect(page.locator('.tip.open')).toBeVisible();
  expect(await popped(page, '.tip')).toBe(true);
  await expect(page.locator('.tip')).toHaveClass(/\banc\b/);
  await expect(nav).toHaveAttribute('data-anc-tip', '');
  const here = await box(page, '.tip');

  const old = await legacyPage(browser, page);
  await old.locator('.nav button[aria-label="全体の設定"]').hover();
  await expect(old.locator('.tip.open')).toBeVisible();
  expect(await old.locator('.tip').evaluate(e => e.hasAttribute('popover'))).toBe(false);
  expect(await box(old, '.tip')).toEqual(here);
  await old.context().close();

  await page.keyboard.press('Escape');
  await expect(page.locator('.tip.open')).toHaveCount(0);
  await expect(nav).not.toHaveAttribute('data-anc-tip', '');
});

test('開いたボタンが外れても左上に飛ばない: メニューは開いた場所に残り、ツールチップは隠れる（レビュー 2026-12-14 #43）', async ({ page, isMobile }) => {
  await open(page);
  await openSelect(page);
  const anc = page.locator('[data-anc-mn]');
  test.skip(!(await anc.count()), 'the menu is not placed at the button here (docked at the bottom on a phone)');
  const before = await box(page, '.mnu');
  await anc.evaluate(e => { e.remove(); });
  // Placed by the JS geometry from then on (as where anchor positioning does not work), at the same place.
  await expect(page.locator('.mnu')).not.toHaveClass(/\banc\b/);
  expect(await popped(page, '.mnu')).toBe(true);
  expect(await box(page, '.mnu')).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(page.locator('.mnuw.open')).toHaveCount(0);

  if (isMobile) return; // the tooltip shows on hover
  await page.locator('.sscrim.open').click({ position: { x: 4, y: 4 } });
  await expect(page.locator('.sheet.open')).toHaveCount(0);
  const nav = page.locator('.nav button[aria-label="全体の設定"]');
  await nav.hover();
  await expect(page.locator('.tip.open')).toBeVisible();
  // Not drawn any more (inside display:none) is the same as gone.
  await nav.evaluate((e: HTMLElement) => { e.style.display = 'none'; });
  await expect(page.locator('.tip.open')).toHaveCount(0);
});

test('高さの小さいメモ: フォーカスが外れて帯が隠れたら、帯のボタンの説明も消える', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the tooltip follows the mouse');
  await page.clock.setFixedTime(T0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) { localStorage.setItem('lgd.v1:global', JSON.stringify({ tourDone: true, sizes: { memo: [2, 1] } })); sessionStorage.setItem('seeded', '1'); }
  });
  await page.goto('/');
  const memo = page.locator('.w[data-w="memo"]');
  await expect(memo).toBeVisible();
  const ab = memo.locator('.ab');
  // A short memo shows its strip only while focused (dashboard.css, @container max-height:190px).
  await expect(ab).toBeHidden();
  await memo.locator('textarea, [contenteditable]').first().focus();
  await expect(ab).toBeVisible();
  await ab.locator('.abb').first().hover();
  await expect(page.locator('.tip.open')).toBeVisible();
  // Only focus changes (no DOM change for watchAnchor to see); the browser treats the hidden button as left by the mouse.
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
  await expect(ab).toBeHidden();
  await expect(page.locator('.tip.open')).toHaveCount(0);
});
