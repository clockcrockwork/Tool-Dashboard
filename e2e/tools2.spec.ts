import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { seedPeer } from './support/share-peer';
import { REGISTRY } from '../src/app/registry/registry';

/**
 * P2d-2 道具の後半の操作（機能・データのゲート）: 表・スクリプト・受け渡しの記録は非同期の記録の保存先（IndexedDB）に入り、再読み込みで
 * 残り、localStorage には入らない（書き出しには P3d から入る）。スクリプトは明示の Run だけで動き、**このページの中ではコードを実行しない**（別の realm、P4e。e2e/script-run.spec.ts）、
 * 結果は保存しない。画像変換は端末の中で変換し、一覧は保存しない。AVIF で書き出せないときは理由と「JPEGでもう一度」。受け渡しは送っても
 * 「未送信」で残し、送れたとは言わない。受信（表示テストの見本）は見えていなければ上部の帯で知らせる。人前では隠すの既定はオン（表・スクリプト・受け渡し）。
 */
const KINDS = ['table', 'script', 'imgconv', 'share'];

type Seed = { unplaced?: string[]; veil?: boolean };
type DashHook = {
  layout: { value: { pos: Record<string, { page: number }> } };
  go: (p: number, s: boolean) => void;
  exportJson: () => string;
  exportAll: () => Promise<{ text: string }>;
  records: { settled: () => Promise<void> } | null;
};

async function open(page: Page, widgets: Record<string, Record<string, unknown>> = {}, seed: Seed = {}): Promise<void> {
  await page.clock.install({ time: new Date('2026-11-19T10:24:36+09:00') });
  const placed = KINDS.filter(k => !(seed.unplaced ?? []).includes(k));
  const items: Record<string, string> = {
    'lgd.v1:global': JSON.stringify({
      v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: Object.keys(REGISTRY),
      off: Object.fromEntries(Object.keys(REGISTRY).filter(k => !placed.includes(k)).map(k => [k, true])),
      place: Object.fromEntries(KINDS.map(k => [k, 'g0'])),
      ...(seed.veil ? { gs: { veil: true } } : {}),
    }),
  };
  for (const [id, sec] of Object.entries(widgets)) items['lgd.v1:w:' + id] = JSON.stringify({ v: 1, ...sec });
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('seeded')) return;
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    sessionStorage.setItem('seeded', '1');
  }, items);
  await page.goto('/');
  await expect(page.locator('.dash')).toBeVisible();
}
const w = (page: Page, kind: string) => page.locator('.w[data-wid="' + kind + '"]');
const toast = (page: Page, text: string) => page.locator('.toast').filter({ hasText: text });
async function toWidget(page: Page, kind: string): Promise<void> {
  await page.evaluate((k) => {
    const d = (window as unknown as { __lgdDash?: DashHook }).__lgdDash;
    const p = d?.layout.value.pos[k];
    if (d && p) d.go(p.page, false);
  }, kind);
  await expect(w(page, kind)).toBeInViewport();
}
async function settled(page: Page): Promise<void> {
  await page.evaluate(async () => { await (window as unknown as { __lgdDash?: DashHook }).__lgdDash?.records?.settled(); });
}
const localText = (page: Page): Promise<string> => page.evaluate(() => Object.keys(localStorage).map(k => k + '=' + (localStorage.getItem(k) ?? '')).join('\n'));
const exported = (page: Page): Promise<string> => page.evaluate(() => (window as unknown as { __lgdDash?: DashHook }).__lgdDash?.exportJson() ?? '');
/** The whole export with the large records (P3d). */
const exportedAll = (page: Page): Promise<string> => page.evaluate(async () => (await (window as unknown as { __lgdDash?: DashHook }).__lgdDash?.exportAll())?.text ?? '');
/**
 * A low-priority strip button: `.abb.mo` is in 「…」 from the start (P5b), `.abb.lo` moves to the top of it when the widget is
 * narrow (仕様書 3章「その他メニュー」), so it is pressed from there.
 */
async function lo(page: Page, kind: string, label: string): Promise<void> {
  const btn = w(page, kind).getByRole('button', { name: label, exact: true });
  if (await btn.isVisible()) { await btn.click(); return; }
  await w(page, kind).getByRole('button', { name: 'その他の操作' }).click();
  await page.locator('.mnuw.open .mnu [role="menuitem"]', { hasText: label }).click();
}
const allowClipboard = (context: BrowserContext): Promise<void> => context.grantPermissions(['clipboard-read', 'clipboard-write']);
/**
 * The browser reports reading the clipboard as not asked yet (`prompt`). The default differs between environments (some
 * start as refused), so a test that expects the request card says so (レビュー 2026-12-04 #28).
 */
const clipAsks = async (page: Page): Promise<void> => { await page.addInitScript(() => {
  const query = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = (d: PermissionDescriptor) => (d.name as string) === 'clipboard-read'
    ? Promise.resolve({ state: 'prompt', name: 'clipboard-read', onchange: null, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false } as unknown as PermissionStatus)
    : query(d);
}); };
/** A 2×2 PNG (red). */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==', 'base64');

test.describe('表', () => {
  test('セルを編集すると IndexedDB に保存され、再読み込みで残る（localStorage には入らず、書き出しには P3d から入る）。Tab で最後のセルの先に行が増える。行の削除は元に戻せる', async ({ page }) => {
    await open(page);
    await toWidget(page, 'table');
    const t = w(page, 'table');
    const b2 = t.locator('input[aria-label="B2"]');
    await b2.fill('30');
    await expect(b2).toHaveValue('30');
    // Tab past the last cell adds a row and moves there.
    await t.locator('input[aria-label="C4"]').click();
    await page.keyboard.press('Tab');
    await expect(t.locator('input[aria-label="A5"]')).toBeFocused();
    await page.keyboard.type('もも');
    // Delete the selected row (5) → 元に戻す brings back only that row.
    await lo(page, 'table', '5行目を削除');
    await expect(t.locator('input[aria-label="A5"]')).toHaveCount(0);
    await toast(page, '5行目を削除しました').getByRole('button', { name: '元に戻す' }).click();
    await expect(t.locator('input[aria-label="A5"]')).toHaveValue('もも');
    await settled(page);
    expect(await localText(page)).not.toContain('もも');
    expect(await exported(page)).not.toContain('もも');
    expect(await exportedAll(page)).toContain('もも');
    await page.reload();
    await toWidget(page, 'table');
    await expect(w(page, 'table').locator('input[aria-label="B2"]')).toHaveValue('30');
    await expect(w(page, 'table').locator('input[aria-label="A5"]')).toHaveValue('もも');
  });

  test('CSV のコピーは書けたことを確かめてから「CSVでコピーしました」。形式を切り替えると Markdown', async ({ page, context, browserName }) => {
    // WebKit cannot be given the clipboard permissions (grantPermissions: Unknown permission: clipboard-write). Same as tools.spec.
    test.skip(browserName !== 'chromium', 'クリップボードの許可は Chromium で確かめる。WebKit は未確認');
    await allowClipboard(context);
    await open(page);
    await toWidget(page, 'table');
    const t = w(page, 'table');
    await t.getByRole('button', { name: 'CSVでコピー' }).click();
    await expect(toast(page, 'CSVでコピーしました')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('品目,数量,単価\r\nりんご,3,120\r\nみかん,5,80\r\nぶどう,1,450');
    await lo(page, 'table', '書き出す形式：');
    await lo(page, 'table', '書き出す形式：');
    await t.getByRole('button', { name: 'Markdownでコピー' }).click();
    await expect(toast(page, 'Markdownでコピーしました')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('| 品目 | 数量 | 単価 |\n| --- | --- | --- |');
  });
});

test.describe('スクリプト', () => {
  test('▶ は明示したときだけ。コードはダッシュボードの外（別の realm）で動き、ページには届かない。結果は保存せず、再読み込みで消える', async ({ page }) => {
    await open(page);
    await toWidget(page, 'script');
    const s = w(page, 'script');
    // Placing and opening never run anything.
    await expect(s.locator('[role="status"]')).toHaveText('');
    await s.locator('.tgts button', { hasText: 'URLを分解' }).click();
    // The code field: in front (大きく表示; on a phone the widget is 2 columns wide and shows no code field, 「コードを開く」).
    await s.getByRole('button', { name: /^(大きく表示|コードを開く)$/ }).click();
    await expect(s).toHaveClass(/\bbig\b/);
    // A script that would change the page if it ran here: there is no page where it runs.
    await page.evaluate(() => { document.title = 'before'; });
    await s.getByRole('button', { name: '名前とショートカット' }).click();
    await s.getByLabel('スクリプトの名前').fill('分解（改）');
    // The name row is closed again (at 3×3 in a small window the output would cover the strip).
    await s.getByRole('button', { name: '名前とショートカット' }).click();
    const code = s.locator('textarea.jsta');
    await code.fill('console.log(typeof window, typeof localStorage);\ndocument.title = "hacked";\nreturn input;');
    await s.getByRole('button', { name: '実行' }).click();
    await expect(s.locator('[role="status"]')).toHaveText('2行目でエラー');
    await expect(s.locator('.jlg.log .x')).toHaveText('undefined undefined');
    await expect(s.locator('.jlg.err .x')).toContainText(/^2行目\u3000ReferenceError/);
    expect(await page.title()).toBe('before');
    // Ctrl+Enter in the code field runs too (explicit).
    await lo(page, 'script', '出力を消す');
    await expect(s.locator('[role="status"]')).toHaveText('');
    await expect(s.locator('.jlg')).toHaveCount(0);
    await code.fill('return input.split("?")[0];');
    await code.click();
    await page.keyboard.press('Control+Enter');
    await expect(s.locator('.jlg.res .x')).toHaveText('https://example.com/search');
    expect(await page.title()).toBe('before');
    // The scripts are saved (IndexedDB), the result is not.
    await settled(page);
    expect(await localText(page)).not.toContain('分解（改）');
    expect(await exportedAll(page)).not.toContain('example.com/search"');
    await page.reload();
    await toWidget(page, 'script');
    const s2 = w(page, 'script');
    await expect(s2.locator('.tgts button', { hasText: '分解（改）' })).toBeVisible();
    await expect(s2.locator('[role="status"]')).toHaveText('');
    await expect(s2.locator('.jlg')).toHaveCount(0);
  });

  test('入力が「選んだ文字」で何も選んでいないと実行せず、理由と「手入力にする」。Alt+1 はトーストで同じ文と「開く」', async ({ page }) => {
    await open(page);
    await toWidget(page, 'script');
    const s = w(page, 'script');
    await s.getByRole('button', { name: '実行' }).click();
    await expect(s.locator('[role="status"]')).toHaveText('入力を取得できませんでした');
    await expect(s.locator('.jlg.err[role="alert"] .x')).toHaveText('文字が選ばれていません');
    await page.keyboard.press('Alt+1');
    await expect(toast(page, '大文字に：文字が選ばれていません')).toBeVisible();
    await s.locator('.jlg.err[role="alert"]').getByRole('button', { name: '手入力にする' }).click();
    await expect(s.getByRole('button', { name: '手入力', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(s.getByLabel('入力する文字')).toBeVisible();
  });

  test('入力が「クリップボード」なら、実行の前に共通の許可のお願い（「手入力にする」も選べる）', async ({ page }) => {
    await clipAsks(page);
    await open(page);
    await toWidget(page, 'script');
    const s = w(page, 'script');
    await s.locator('.tgts button', { hasText: 'JSON整形' }).click();
    await s.getByRole('button', { name: '実行' }).click();
    const card = s.locator('.pmw .perm');
    await expect(card).toContainText('クリップボードを読みますか？');
    await card.getByRole('button', { name: '手入力にする' }).click();
    await expect(s.getByRole('button', { name: '手入力', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('画像変換', () => {
  test('端末の中で WebP に変換し、AVIF で書き出せないときは理由と「JPEGでもう一度」。一覧は保存しない', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Chromium の書き出せる形式で確かめる');
    await open(page);
    await toWidget(page, 'imgconv');
    const c = w(page, 'imgconv');
    await c.locator('input[type=file]').setInputFiles({ name: '赤.png', mimeType: 'image/png', buffer: PNG });
    await expect(c.locator('.frow b')).toHaveText('赤.webp');
    await expect(c.locator('.icsum')).toContainText('1件');
    await expect(c.getByRole('button', { name: '赤.webpを保存' })).toBeVisible();
    // Not an image → left out (told).
    await c.locator('input[type=file]').setInputFiles({ name: 'メモ.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
    await expect(toast(page, '画像ではないファイルを除きました（1件）')).toBeVisible();
    // AVIF cannot be written by Chromium's canvas: the row says why and offers JPEG.
    await page.evaluate(() => {
      const d = (window as unknown as { __lgdDash?: { setCfg: (id: string, k: string, v: string) => boolean } }).__lgdDash;
      d?.setCfg('imgconv', 'fmt', 'AVIF');
    });
    await c.getByRole('button', { name: 'この設定でもう一度' }).click();
    await expect(c.locator('.frow.err')).toContainText('このブラウザはAVIFで書き出せません');
    await c.getByRole('button', { name: 'JPEGでもう一度' }).click();
    await expect(c.locator('.frow b')).toHaveText('赤.jpg');
    expect(await exported(page)).not.toContain('赤');
    expect(await localText(page)).not.toContain('赤');
    await page.reload();
    await toWidget(page, 'imgconv');
    await expect(w(page, 'imgconv').locator('.frow')).toHaveCount(0);
    await expect(w(page, 'imgconv').locator('.drop .hv')).toHaveText(/画像をドロップ|画像を選ぶ/);
  });
});

test.describe('受け渡し', () => {
  test('中継サーバーが無ければ送れたとは言わず「未送信」で一覧に残る（IndexedDB に保存、入力中の文字は保存しない）。消すは元に戻せる', async ({ page }) => {
    await open(page);
    // A paired device with no relay set (P4g; sending between two devices is e2e/share-net.spec.ts).
    await seedPeer(page, 'iPhone');
    await toWidget(page, 'share');
    const s = w(page, 'share');
    // The first list is empty (利用者の決定 2026-11-30: no sample rows).
    await expect(s.locator('.srow')).toHaveCount(0);
    await expect(s.getByText('送ったものと届いたものがここに並びます')).toBeVisible();
    await s.getByRole('button', { name: 'iPhone' }).click();
    await s.getByLabel('送る文やURL').fill('駅の北口に着きました');
    await page.keyboard.press('Enter');
    await expect(toast(page, '送れませんでした。中継サーバーのURLと接続を確かめてください。一覧に「未送信」で残しました')).toBeVisible();
    await expect(page.locator('.toast').filter({ hasText: '送りました' })).toHaveCount(0);
    const row = s.locator('.srow').first();
    await expect(row.locator('.cn b')).toHaveText('駅の北口に着きました');
    await expect(row.locator('.cn > span')).toHaveText('iPhoneへ・たった今・未送信');
    await expect(s.getByLabel('送る文やURL')).toHaveValue('');
    await s.getByLabel('送る文やURL').fill('書きかけ');
    await row.getByRole('button', { name: '一覧から消す' }).click();
    await expect(s.locator('.srow')).toHaveCount(0);
    await toast(page, '一覧から消しました').getByRole('button', { name: '元に戻す' }).click();
    await expect(s.locator('.srow')).toHaveCount(1);
    await settled(page);
    expect(await localText(page)).not.toContain('駅の北口に着きました');
    expect(await exported(page)).not.toContain('駅の北口に着きました');
    await page.reload();
    await toWidget(page, 'share');
    const s2 = w(page, 'share');
    await expect(s2.locator('.srow').first().locator('.cn b')).toHaveText('駅の北口に着きました');
    await expect(s2.getByRole('button', { name: 'iPhone' })).toHaveAttribute('aria-pressed', 'true');
    await expect(s2.getByLabel('送る文やURL')).toHaveValue('');
  });

  test('クリップボード履歴・メモの「別の端末へ送る」も受け渡しへ（未送信）', async ({ page }) => {
    await open(page);
    await seedPeer(page, 'iPhone');
    await page.evaluate(() => {
      const d = (window as unknown as { __lgdDash?: { openWidget: (id: string) => void } }).__lgdDash;
      d?.openWidget('clip');
    });
    await page.locator('.w[data-wid="clip"]').getByRole('button', { name: 'npm run dev を別の端末へ送る' }).click();
    await expect(toast(page, '送れませんでした。中継サーバーのURLと接続を確かめてください。一覧に「未送信」で残しました')).toBeVisible();
    await page.keyboard.press('Escape');
    await toWidget(page, 'share');
    await expect(w(page, 'share').locator('.srow').first().locator('.cn b')).toHaveText('npm run dev');
  });

  test('受信（表示テストの見本）: 受け渡しが見えていなければ上部の帯。×は帯を隠すだけ。確認が要る受信はカードで受け取る・断る', async ({ page }) => {
    await open(page, {}, { unplaced: ['share'] });
    const recv = async (label: string): Promise<void> => {
      await page.locator('.nav button[aria-label="全体の設定"]').click();
      const sheet = page.locator('.sheet.open[aria-label="全体の設定"]');
      const sec = sheet.locator('button.dsc', { hasText: '表示テスト' });
      if ((await sec.getAttribute('aria-expanded')) !== 'true') await sec.click();
      await sheet.getByRole('button', { name: label }).click();
      await expect(sheet).toHaveCount(0);
    };
    await recv('受信: 文');
    const bar = page.locator('.rcv.open');
    await expect(bar).toContainText('iPhoneから文：駅前の店、19時に予約しました');
    await bar.getByRole('button', { name: '通知を閉じる' }).click();
    await expect(page.locator('.rcv.open')).toHaveCount(0);
    await recv('受信: 近くの端末');
    await expect(page.locator('.rcv.open')).toContainText('Galaxy Tab（LocalSend）が画像を送ろうとしています');
    await page.locator('.rcv.open').getByRole('button', { name: '確認' }).click();
    // Not placed: temporary use opens it; the request card is on top of the list.
    const s = w(page, 'share');
    await expect(s.locator('.sreq')).toContainText('Galaxy Tab（LocalSend）が画像を送ろうとしています');
    await s.locator('.sreq').getByRole('button', { name: '受け取る' }).click();
    await expect(s.locator('.sreq')).toHaveCount(0);
    await expect(s.locator('.srow').first().locator('.cn b')).toHaveText('スクリーンショット.png');
  });
});

test('人前では隠す: 表・スクリプト・受け渡しは既定で隠れ、画像変換は隠れない（中身は描かない）', async ({ page }) => {
  await open(page, {}, { veil: true });
  for (const k of ['table', 'script', 'share']) {
    await toWidget(page, k);
    await expect(w(page, k)).toHaveClass(/\bveil\b/);
    await expect(w(page, k).locator('.in')).toBeHidden();
    await expect(w(page, k).locator('.veilc button')).toBeVisible();
  }
  await toWidget(page, 'imgconv');
  await expect(w(page, 'imgconv')).not.toHaveClass(/\bveil\b/);
  // 「表示する」 shows it for now.
  await toWidget(page, 'table');
  await w(page, 'table').locator('.veilc button').click();
  await expect(w(page, 'table').locator('input[aria-label="A1"]')).toBeVisible();
});

test('未読の件数（利用者の決定 2026-11-30）: 一覧のボタンのバッジとタブ名の「(N)」。受け渡しを置いていなくても、再読み込みのあとも残る未読から出る', async ({ page }) => {
  await open(page, {}, { unplaced: ['share'] });
  const idx = page.locator('.nav .bdgw');
  await expect(idx.locator('.bdg')).toHaveCount(0);
  const base = await page.title();
  await page.locator('.nav button[aria-label="全体の設定"]').click();
  const sheet = page.locator('.sheet.open[aria-label="全体の設定"]');
  await sheet.locator('button.dsc', { hasText: '表示テスト' }).click();
  await sheet.getByRole('button', { name: '受信: 文' }).click();
  await expect(idx.locator('.bdg')).toHaveText('1');
  await expect(idx.locator('button')).toHaveAttribute('aria-label', 'ウィジェット一覧から移動、未読1件');
  await expect(page).toHaveTitle('(1) ' + base);
  // Saved unread rows (IndexedDB) give the badge and the title after a reload, before the share widget is ever opened.
  await settled(page);
  await page.reload();
  await expect(page.locator('.nav .bdgw .bdg')).toHaveText('1');
  await expect(page).toHaveTitle('(1) ' + base);
  await expect(page.locator('.rcv.open')).toContainText('iPhoneから文：駅前の店、19時に予約しました');
  // Read (コピー on the bar marks it read): the badge and the prefix go.
  await page.locator('.rcv.open').getByRole('button', { name: 'コピー' }).click();
  await expect(page.locator('.nav .bdgw .bdg')).toHaveCount(0);
  await expect(page).toHaveTitle(base);
});
