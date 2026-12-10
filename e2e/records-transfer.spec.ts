import { expect, test, type Page } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';

/**
 * P3d 大きな記録（IndexedDB）: 2つのタブで同じ表を開くと、片方の変更がもう片方にも出る（後から書いた方で丸ごと置き換わらない）。
 * 書き出したファイルには表も入り、読み込むと表も戻る。読み込む前の状態は1つ残り、再読み込みのあとでも「読み込む前に戻す」で戻せる。
 */
type DashHook = {
  layout: { value: { pos: Record<string, { page: number }> } };
  go: (p: number, s: boolean) => void;
  exportAll: () => Promise<{ text: string }>;
  records: { settled: () => Promise<void> } | null;
};
const SEED = {
  'lgd.v1:global': JSON.stringify({
    v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: Object.keys(REGISTRY),
    off: Object.fromEntries(Object.keys(REGISTRY).filter(k => k !== 'table').map(k => [k, true])),
    place: { table: 'g0' },
  }),
};

async function open(page: Page): Promise<void> {
  await page.addInitScript((s) => {
    if (localStorage.getItem('lgd.v1:global')) return;
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
  }, SEED);
  await page.goto('/');
  await expect(page.locator('.dash')).toBeVisible();
  await page.evaluate(() => {
    const d = (window as unknown as { __lgdDash?: DashHook }).__lgdDash;
    const p = d?.layout.value.pos.table;
    if (d && p) d.go(p.page, false);
  });
  await expect(cell(page, 'B2')).toBeVisible();
}
const cell = (page: Page, name: string) => page.locator('.w[data-wid="table"] input[aria-label="' + name + '"]');
async function settled(page: Page): Promise<void> {
  await page.evaluate(async () => { await (window as unknown as { __lgdDash?: DashHook }).__lgdDash?.records?.settled(); });
}
async function dataSection(page: Page) {
  await page.locator('.nav button[aria-label="全体の設定"]').click();
  const sheet = page.locator('.sheet.open[aria-label="全体の設定"]');
  // The section remembers whether it is open (a setting): open it only when closed.
  if (!await sheet.getByRole('button', { name: 'ファイルに保存' }).isVisible()) await sheet.getByRole('button', { name: 'データ' }).click();
  await expect(sheet.getByRole('button', { name: 'ファイルに保存' })).toBeVisible();
  return sheet;
}

test('2つのタブ: 片方で変えた表が、もう片方にも出る（再読み込みしない）', async ({ context }) => {
  const a = await context.newPage();
  await open(a);
  const b = await context.newPage();
  await open(b);
  await cell(a, 'B2').fill('タブAで書いた');
  await cell(a, 'B2').blur();
  await expect(cell(b, 'B2')).toHaveValue('タブAで書いた');
  await cell(b, 'C3').fill('タブBで書いた');
  await cell(b, 'C3').blur();
  await expect(cell(a, 'C3')).toHaveValue('タブBで書いた');
  // Neither tab wrote its older table over the other's change.
  await expect(cell(a, 'B2')).toHaveValue('タブAで書いた');
  await expect(cell(b, 'B2')).toHaveValue('タブAで書いた');
});

test('書き出しに表が入り、読み込むと表も戻る。読み込む前の状態は再読み込みのあとも「読み込む前に戻す」で戻せる', async ({ page }) => {
  await open(page);
  await cell(page, 'B2').fill('書き出した表');
  await cell(page, 'B2').blur();
  await settled(page);
  const file = await page.evaluate(async () => (await (window as unknown as { __lgdDash?: DashHook }).__lgdDash?.exportAll())?.text ?? '');
  expect(file).toContain('書き出した表');

  await cell(page, 'B2').fill('あとで変えた表');
  await cell(page, 'B2').blur();
  await settled(page);
  let sheet = await dataSection(page);
  await expect(sheet.getByRole('button', { name: '読み込む前に戻す' })).toHaveCount(0);
  await sheet.locator('input[type=file]').setInputFiles({ name: 'dashboard.json', mimeType: 'application/json', buffer: Buffer.from(file) });
  const dlg = page.locator('.dlg.open');
  await expect(dlg).toContainText('表・会話・スケッチ');
  await dlg.getByRole('button', { name: '置き換える' }).click();
  await expect(page.locator('.toast').filter({ hasText: '読み込みました' })).toBeVisible();
  // The file brought its own settings: the データ section is closed there (it was when the file was written).
  await page.keyboard.press('Escape');
  sheet = await dataSection(page);
  await expect(sheet.getByRole('button', { name: '読み込む前に戻す' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cell(page, 'B2')).toHaveValue('書き出した表');
  await settled(page);

  await page.reload();
  await expect(page.locator('.dash')).toBeVisible();
  sheet = await dataSection(page);
  await sheet.getByRole('button', { name: '読み込む前に戻す' }).click();
  await expect(dlg).toContainText('読み込む前の設定と記録に戻します');
  await dlg.getByRole('button', { name: '戻す' }).click();
  await expect(page.locator('.toast').filter({ hasText: '読み込む前に戻しました' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: '読み込む前に戻す' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const d = (window as unknown as { __lgdDash?: DashHook }).__lgdDash;
    const p = d?.layout.value.pos.table;
    if (d && p) d.go(p.page, false);
  });
  await expect(cell(page, 'B2')).toHaveValue('あとで変えた表');
});

// Review 2026-12-10 #36: the table was put back without asking, and what was typed after the reading was lost.
test('読み込んだあとに表を書き換えてから「元に戻す」を押すと、先に確かめる', async ({ page }) => {
  await open(page);
  await cell(page, 'B2').fill('書き出した表');
  await cell(page, 'B2').blur();
  await settled(page);
  const file = await page.evaluate(async () => (await (window as unknown as { __lgdDash?: DashHook }).__lgdDash?.exportAll())?.text ?? '');
  const sheet = await dataSection(page);
  await sheet.locator('input[type=file]').setInputFiles({ name: 'dashboard.json', mimeType: 'application/json', buffer: Buffer.from(file) });
  const dlg = page.locator('.dlg.open');
  await dlg.getByRole('button', { name: '置き換える' }).click();
  const done = page.locator('.toast').filter({ hasText: '読み込みました' });
  await expect(done).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const d = (window as unknown as { __lgdDash?: DashHook }).__lgdDash;
    const p = d?.layout.value.pos.table;
    if (d && p) d.go(p.page, false);
  });
  await cell(page, 'B2').fill('読み込んだあとの入力');
  await cell(page, 'B2').blur();
  await settled(page);
  await done.getByRole('button', { name: '元に戻す' }).click();
  await expect(dlg).toContainText('読み込んだあとに変えた内容も');
  await dlg.getByRole('button', { name: 'キャンセル' }).click();
  await expect(cell(page, 'B2')).toHaveValue('読み込んだあとの入力');
});

// Review 2026-12-10 #36 (2nd): an edit made in another tab after the reading was undone without asking, in both tabs.
test('別のタブで表を書き換えたあとに「元に戻す」を押しても、先に確かめる', async ({ context }) => {
  const a = await context.newPage();
  await open(a);
  await cell(a, 'B2').fill('書き出した表');
  await cell(a, 'B2').blur();
  await settled(a);
  const file = await a.evaluate(async () => (await (window as unknown as { __lgdDash?: DashHook }).__lgdDash?.exportAll())?.text ?? '');
  const sheet = await dataSection(a);
  await sheet.locator('input[type=file]').setInputFiles({ name: 'dashboard.json', mimeType: 'application/json', buffer: Buffer.from(file) });
  const dlg = a.locator('.dlg.open');
  await dlg.getByRole('button', { name: '置き換える' }).click();
  const done = a.locator('.toast').filter({ hasText: '読み込みました' });
  await expect(done).toBeVisible();
  await a.keyboard.press('Escape');
  const b = await context.newPage();
  await open(b);
  await cell(b, 'B2').fill('タブBで書いた');
  await cell(b, 'B2').blur();
  await a.evaluate(() => {
    const d = (window as unknown as { __lgdDash?: DashHook }).__lgdDash;
    const p = d?.layout.value.pos.table;
    if (d && p) d.go(p.page, false);
  });
  await expect(cell(a, 'B2')).toHaveValue('タブBで書いた');
  await done.getByRole('button', { name: '元に戻す' }).click();
  await expect(dlg).toContainText('読み込んだあとに変えた内容も');
  await dlg.getByRole('button', { name: 'キャンセル' }).click();
  await expect(cell(b, 'B2')).toHaveValue('タブBで書いた');
});
