import { expect, test, type Page } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';

/**
 * P4a データ表示の入れ方（docs/lgd/p4.md）: 設定「データ」で 見本・手入力・表 を選ぶ。手入力は設定の「値」、表は表のウィジェットの
 * 記録を読む（書かない）。表を変えるとグラフも変わる。読めない値は作り足さず、理由を出す。設定は再読み込みのあとも残る.
 */
const T0 = new Date('2026-11-19T10:24:36+09:00');
test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });

async function open(page: Page, kinds: readonly string[], extra: Record<string, unknown> = {}): Promise<void> {
  await page.clock.setFixedTime(T0);
  const g = JSON.stringify({
    v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: Object.keys(REGISTRY),
    off: Object.fromEntries(Object.keys(REGISTRY).filter(k => !kinds.includes(k)).map(k => [k, true])),
    place: Object.fromEntries(kinds.map(k => [k, 'g0'])), ...extra,
  });
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('seeded')) return;
    localStorage.setItem('lgd.v1:global', s);
    sessionStorage.setItem('seeded', '1');
  }, g);
  await page.goto('/');
  for (const k of kinds) await expect(w(page, k)).toBeVisible();
}
const w = (page: Page, id: string) => page.locator(`.w[data-wid="${id}"]`);
/** 編集モードでウィジェットを押して「ウィジェットの設定」を開く. */
async function settings(page: Page, id: string) {
  await page.locator('.nav button[aria-label="ウィジェットを編集"]').click();
  await w(page, id).click();
  const sheet = page.locator('.sheet.open[aria-label="ウィジェットの設定"]');
  await expect(sheet).toBeVisible();
  return sheet;
}
async function done(page: Page): Promise<void> {
  await page.locator('.nav').getByRole('button', { name: '完了' }).click();
  await expect(page.locator('.sheet.open[aria-label="ウィジェットの設定"]')).toHaveCount(0);
}
const bars = (page: Page) => w(page, 'bar').locator('.bar');

test('見本のままなら今までの7本。手入力にすると入れた値だけの棒になり、読めない値は作り足さずに理由を出す', async ({ page }) => {
  await open(page, ['bar']);
  await expect(bars(page)).toHaveCount(7);
  await expect(w(page, 'bar').locator('.bar.on')).toHaveAttribute('title', '木 5h');

  const sheet = await settings(page, 'bar');
  // 「値」は手入力のときだけ、「表」は表のときだけ.
  const vals = sheet.getByLabel('値（「ラベル 値」をカンマか改行で区切る）');
  await expect(vals).toHaveCount(0);
  await sheet.getByRole('group', { name: 'データ' }).getByRole('button', { name: '手入力' }).click();
  await expect(vals).toBeVisible();
  await expect(sheet.getByRole('button', { name: '表', exact: true })).toHaveCount(1);
  // Nothing entered yet: no sample bars.
  await expect(bars(page)).toHaveCount(0);
  await expect(w(page, 'bar').locator('.chart-note')).toHaveText('値がありません。設定の「データ」で値を入れてください');

  await vals.fill('朝 3, 昼 6');
  await expect(bars(page)).toHaveCount(2);
  await expect(bars(page).nth(0)).toHaveAttribute('title', '朝 3h');
  await expect(w(page, 'bar').locator('.bar.on')).toHaveAttribute('title', '昼 6h');
  await expect(w(page, 'bar').locator('.num').first()).toHaveText('9h');

  await vals.fill('朝 3, 昼');
  await vals.blur();
  await expect(sheet.locator('.ferr')).toContainText('2つ目の値を読めません');
  await expect(bars(page)).toHaveCount(0);
  await expect(w(page, 'bar').locator('.chart-note')).toHaveText('値を読めません（2つ目）');
});

test('表から: 最初の表の B 列を読み、表を変えるとグラフも変わる。再読み込みのあとも同じ', async ({ page }) => {
  await open(page, ['bar', 'table']);
  const sheet = await settings(page, 'bar');
  await sheet.getByRole('group', { name: 'データ' }).getByRole('button', { name: '表' }).click();
  await expect(sheet.getByRole('button', { name: '表', exact: false }).filter({ hasText: '最初の表' })).toBeVisible();
  // The prototype's table: 品目・数量・単価 → 数量 (B).
  await expect(bars(page)).toHaveCount(3);
  await expect(bars(page).nth(0)).toHaveAttribute('title', 'りんご 3h');
  await expect(w(page, 'bar').locator('.bar.on')).toHaveAttribute('title', 'ぶどう 1h');
  await sheet.getByLabel('値の列（ラベルはA列）').fill('C');
  await expect(bars(page).nth(2)).toHaveAttribute('title', 'ぶどう 450h');
  await sheet.getByLabel('単位').fill('円');
  await sheet.getByLabel('見出し').fill('単価');
  await expect(w(page, 'bar').locator('.cap').first()).toHaveText('単価');
  await done(page);

  await w(page, 'table').locator('input[aria-label="C3"]').fill('95');
  await expect(bars(page).nth(1)).toHaveAttribute('title', 'みかん 95円');
  await w(page, 'table').locator('input[aria-label="C3"]').blur();
  // The chart only reads the table: the table's record is the table's, the chart's settings are its own.
  await page.evaluate(async () => { await (window as unknown as { __lgdDash?: { records?: { settled: () => Promise<void> } } }).__lgdDash?.records?.settled(); });
  await page.reload();
  await expect(bars(page)).toHaveCount(3);
  await expect(bars(page).nth(1)).toHaveAttribute('title', 'みかん 95円');
});

test('円・折れ線・ヒートマップ・ドーナツも手入力の値で描く', async ({ page }) => {
  await open(page, ['pie', 'line', 'heat', 'donut']);
  const pick = async (id: string, fd: string, v: string) => {
    const sheet = await settings(page, id);
    await sheet.getByRole('group', { name: 'データ' }).getByRole('button', { name: fd }).click();
    await sheet.getByLabel(/^値（/).fill(v);
    await done(page);
  };
  await pick('pie', '手入力', 'A 1, B 5, C 0, D 3, E 2');
  await expect(w(page, 'pie').locator('[role="img"]')).toHaveAttribute('aria-label', 'B45% D27% その他27%');
  await pick('line', '手入力', '1月 80, 2月 100');
  await expect(w(page, 'line').locator('.num').nth(0)).toHaveText('100');
  await expect(w(page, 'line').locator('.num').nth(1)).toHaveText('+25%');
  await pick('heat', '手入力', '0, 1, 2, 3');
  await expect(w(page, 'heat').locator('.hm span')).toHaveCount(4);
  await pick('donut', '手入力', '3/8');
  await expect(w(page, 'donut').locator('.num')).toHaveText('3/8');
});

test('人前では隠す表を読むグラフは、表を隠している間は一緒に隠れる', async ({ page }) => {
  // The table hides in public by default; the bar does not.
  await open(page, ['bar', 'table'], { gs: { veil: true } });
  await expect(w(page, 'table')).toHaveClass(/\bveil\b/);
  await expect(w(page, 'bar')).not.toHaveClass(/\bveil\b/);
  const sheet = await settings(page, 'bar');
  await sheet.getByRole('group', { name: 'データ' }).getByRole('button', { name: '表' }).click();
  await expect(sheet.getByText('「表」が人前では隠すので、中身を隠している間はこのウィジェットも隠れます。')).toBeVisible();
  await done(page);
  await expect(w(page, 'bar')).toHaveClass(/\bveil\b/);
  await expect(w(page, 'bar').locator('.veilc button')).toBeVisible();
  // 「表示する」はそのグラフだけ（表は隠れたまま）.
  await w(page, 'bar').locator('.veilc button').click();
  await expect(w(page, 'bar')).not.toHaveClass(/\bveil\b/);
  await expect(w(page, 'table')).toHaveClass(/\bveil\b/);
});
