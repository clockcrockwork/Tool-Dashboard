import { expect, test, type Page } from '@playwright/test';

/**
 * P3e 複数置く（実装ガイド 7.4、docs/lgd/p3.md「P3e 複数置く」）: 2つ目を置ける（「ウィジェットを追加」の ＋「ここにも置く」）、
 * 名前で見分けられる（「メモ 2」、設定の「ウィジェットの名前」）、既定は独立した記録、ほかの配置の記録を使うのは設定の「記録」で
 * 選んだときだけ（自分の記録は残り、戻せば戻る）。再読み込みのあとも残る.
 */
const T0 = new Date('2026-11-19T10:24:36+09:00');

test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
// Each test opens sheets 6〜10 times and reloads: about 12 s on WebKit here, and over 30 s on the slower CI runner
// (2026-12-13, the last step timed out on mobile-webkit). The steps keep their own 5 s expectations.
test.describe.configure({ timeout: 90_000 });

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
const memo = (page: Page, id: string) => page.locator(`.w[data-wid="${id}"]`);
/** メモに書いて入力を終える（狭い画面では書くと大きく表示になるので、戻る操作で元の大きさに戻す）. */
async function write(page: Page, id: string, text: string): Promise<void> {
  const ta = memo(page, id).locator('textarea');
  await ta.fill(text);
  if (await memo(page, id).evaluate(el => el.classList.contains('big'))) {
    await page.keyboard.press('Escape');
    await expect(memo(page, id)).not.toHaveClass(/\bbig\b/);
  }
  await ta.blur();
}
const toast = (page: Page, text: string | RegExp) => page.locator('.toast').filter({ hasText: text });

/** 一覧 → ウィジェットを追加. */
async function addSheet(page: Page) {
  await page.locator('.nav button[aria-label^="ウィジェット一覧"]').click();
  await page.locator('.sheet.open[aria-label="ウィジェット一覧"]').getByRole('button', { name: 'ウィジェットを追加' }).click();
  const add = page.locator('.sheet.open[aria-label="ウィジェットを追加"]');
  await expect(add).toBeVisible();
  return add;
}
/** 一覧の名前から、そのウィジェットへ移動する. */
async function goTo(page: Page, name: string): Promise<void> {
  await page.locator('.nav button[aria-label^="ウィジェット一覧"]').click();
  const idx = page.locator('.sheet.open[aria-label="ウィジェット一覧"]');
  await expect(idx).toBeVisible();
  await idx.getByRole('button', { name, exact: true }).click();
}
/** 「ウィジェットを追加」を閉じる（Esc は先に吹き出しを閉じることがあるので、閉じるボタン）. */
async function closeAdd(page: Page): Promise<void> {
  const add = page.locator('.sheet.open[aria-label="ウィジェットを追加"]');
  await add.getByRole('button', { name: '閉じる' }).click();
  await expect(add).toBeHidden();
}
/** 編集モードでウィジェットを押して「ウィジェットの設定」を開く. */
async function settings(page: Page, id: string) {
  await page.locator('.nav button[aria-label="ウィジェットを編集"]').click();
  await memo(page, id).click();
  const sheet = page.locator('.sheet.open[aria-label="ウィジェットの設定"]');
  await expect(sheet).toBeVisible();
  return sheet;
}

test('2つ目のメモを置き、名前で見分け、記録は既定で別々。設定で同じ記録を選べ、戻すと自分の記録に戻る', async ({ page }) => {
  await open(page);
  await write(page, 'memo', '1つ目のメモ');

  // 「ウィジェットを追加」: メモは置いてあっても ＋（ここにも置く）。1つだけの種類（検索）は置いてあれば ＋ を出さない.
  const add = await addSheet(page);
  await expect(add.getByRole('button', { name: /^検索を「.+」にも置く$/ })).toHaveCount(0);
  await add.getByRole('button', { name: /^メモを「.+」にも置く$/ }).click();
  await expect(toast(page, /メモ 2 を「.+」に追加しました/)).toBeVisible();
  await closeAdd(page);

  // 名前で見分ける: 一覧に「メモ 2」、見出しも「メモ 2」。記録は別（初めの文）.
  await goTo(page, 'メモ 2');
  const m2 = memo(page, 'memo#2');
  await expect(m2).toBeVisible();
  await expect(m2.locator('textarea')).not.toHaveValue('1つ目のメモ');
  await write(page, 'memo#2', '2つ目のメモ');
  await expect(memo(page, 'memo').locator('textarea')).toHaveValue('1つ目のメモ');

  // 設定: 名前を付ける、記録を「メモ」と同じにする.
  const sheet = await settings(page, 'memo#2');
  await sheet.getByRole('textbox', { name: 'ウィジェットの名前' }).fill('買い物');
  await expect(sheet.locator('.sh .st')).toHaveText('買い物');
  await sheet.getByRole('button', { name: /^記録/ }).click();
  await page.getByRole('option', { name: '「メモ」と同じ' }).click();
  await expect(toast(page, '買い物 は「メモ」の記録を使います')).toBeVisible();
  await expect(sheet).toContainText('ほかのウィジェットと同じ記録を見ています');
  await expect(m2.locator('textarea')).toHaveValue('1つ目のメモ');

  // 戻すと、自分の記録（2つ目のメモ）に戻る.
  await sheet.getByRole('button', { name: /^記録/ }).click();
  await page.getByRole('option', { name: 'このウィジェットの記録' }).click();
  await expect(m2.locator('textarea')).toHaveValue('2つ目のメモ');

  // もう一度同じ記録にして、再読み込みのあとも名前・記録の選択が残る.
  await sheet.getByRole('button', { name: /^記録/ }).click();
  await page.getByRole('option', { name: '「メモ」と同じ' }).click();
  await expect(m2.locator('textarea')).toHaveValue('1つ目のメモ');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.locator('.w[data-w="todo"]')).toBeVisible();
  await goTo(page, '買い物');
  await expect(memo(page, 'memo#2').locator('textarea')).toHaveValue('1つ目のメモ');
  // 自分の記録は消えていない.
  expect(await page.evaluate(() => localStorage.getItem('lgd.v1:w:memo#2') ?? '')).toContain('2つ目のメモ');
});

test('外したメモは「ここにも置く」で記録ごと先に戻る（外すのは削除ではない）', async ({ page }) => {
  await open(page);
  let add = await addSheet(page);
  await add.getByRole('button', { name: /^メモを「.+」にも置く$/ }).click();
  await closeAdd(page);
  await goTo(page, 'メモ 2');
  // 狭い画面では書くと大きく表示になる。そのまま外しても、戻したときは元の大きさ.
  await memo(page, 'memo#2').locator('textarea').fill('残しておく');
  await memo(page, 'memo#2').click({ button: 'right', position: { x: 20, y: 10 } });
  await page.getByRole('menuitem', { name: 'ボードから外す' }).click();
  await expect(toast(page, 'メモ 2 をボードから外しました')).toBeVisible();
  add = await addSheet(page);
  await add.getByRole('button', { name: /^メモを「.+」にも置く$/ }).click();
  // 1回目の「追加しました」がまだ出ていることがあるので最後のもの.
  await expect(toast(page, /メモ 2 を「.+」に追加しました/).last()).toBeVisible();
  // 戻ったのは外した「メモ 2」（新しい「メモ 3」ではない）.
  await expect(page.locator('.w[data-wid="memo#3"]')).toHaveCount(0);
  await expect(memo(page, 'memo#2')).not.toHaveClass(/\bbig\b/);
  await closeAdd(page);
  await goTo(page, 'メモ 2');
  await expect(memo(page, 'memo#2').locator('textarea')).toHaveValue('残しておく');
});
