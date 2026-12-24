import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';
import { IC } from '../src/app/parts/icons';

/**
 * P2d-1 道具の前半の操作（機能・データのゲート）: 電卓の表示は画面を移っても残り再読み込みで 0、割り勘・税込・税抜・カラーピッカーの
 * 記録は再読み込みで残る、パスワードは保存も書き出しもしない、コピーは書けたことを確かめてから成功と言う（開発フロー 5章
 * 「結果を正しく言う」）、環境音とミュージックは外しても・閉じても・画面を移っても続く（継続実行）、スライドショーは表示中だけ送り、
 * 動きを減らす設定では自動で送らない（仕様書 5章）、クリップボード履歴の保存と元に戻す、サイコロの面の数.
 */
const KINDS = ['calc', 'split', 'tax', 'convert', 'pass', 'color', 'dice', 'clip', 'toast', 'slides', 'music', 'mixer'];

type Seed = { unplaced?: string[] };
type DashHook = {
  layout: { value: { pos: Record<string, { page: number }> } };
  go: (p: number, s: boolean) => void;
  exportJson: () => string;
  unplace: (id: string) => void;
};

async function open(page: Page, widgets: Record<string, Record<string, unknown>> = {}, seed: Seed = {}): Promise<void> {
  await page.clock.install({ time: new Date('2026-11-19T10:24:36+09:00') });
  const placed = KINDS.filter(k => !(seed.unplaced ?? []).includes(k));
  const items: Record<string, string> = {
    'lgd.v1:global': JSON.stringify({
      v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: Object.keys(REGISTRY),
      off: Object.fromEntries(Object.keys(REGISTRY).filter(k => !placed.includes(k)).map(k => [k, true])),
      place: Object.fromEntries(KINDS.map(k => [k, 'g0'])),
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
/** Goes to the screen that has `kind`. */
async function toWidget(page: Page, kind: string): Promise<void> {
  await page.evaluate((k) => {
    const d = (window as unknown as { __lgdDash?: DashHook }).__lgdDash;
    const p = d?.layout.value.pos[k];
    if (d && p) d.go(p.page, false);
  }, kind);
  await expect(w(page, kind)).toBeInViewport();
}
/** Goes to a screen that does not have `kind` (the board has more than one screen). */
async function awayFrom(page: Page, kind: string): Promise<void> {
  const ok = await page.evaluate((k) => {
    const d = (window as unknown as { __lgdDash?: DashHook }).__lgdDash;
    const pos = d?.layout.value.pos ?? {};
    const here = pos[k]?.page;
    const other = Object.values(pos).map(p => p.page).find(p => p !== here);
    if (!d || other === undefined) return false;
    d.go(other, false);
    return true;
  }, kind);
  expect(ok).toBe(true);
  await expect(w(page, kind)).not.toBeInViewport();
}
/** The settings sheet of a widget (edit mode → the widget). */
async function settingsOf(page: Page, kind: string): Promise<ReturnType<Page['locator']>> {
  await toWidget(page, kind);
  await page.locator('.nav button[aria-label="ウィジェットを編集"]').click();
  await w(page, kind).click();
  const sheet = page.locator('.sheet.open[aria-label="ウィジェットの設定"]');
  await expect(sheet.locator('.sh .st')).toHaveText(REGISTRY[kind]?.n ?? '');
  return sheet;
}
async function closeSettings(page: Page): Promise<void> {
  const sheet = page.locator('.sheet.open[aria-label="ウィジェットの設定"]');
  await sheet.getByRole('button', { name: '設定を閉じる' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.dash.edit')).toHaveCount(0);
}
const saved = (page: Page): Promise<string> => page.evaluate(() => Object.keys(localStorage).map(k => k + '=' + (localStorage.getItem(k) ?? '')).join('\n'));
const readClipboard = (page: Page): Promise<string> => page.evaluate(() => navigator.clipboard.readText());
/** Makes writing to the clipboard fail in the page (as when the browser refuses it). */
async function refuseClipboardWrite(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')) });
  });
}
const allowClipboard = (context: BrowserContext): Promise<void> => context.grantPermissions(['clipboard-read', 'clipboard-write']);

test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
test.skip(({ browserName }) => browserName !== 'chromium', 'クリップボードの許可と音は Chromium で確かめる。WebKit は未確認');

// ----- 電卓 -----

test('電卓: 1280÷3= で 426.6666667。画面を移って戻っても残り、再読み込みで 0（保存しない）', async ({ page }) => {
  await open(page);
  await toWidget(page, 'calc');
  const calc = w(page, 'calc');
  for (const k of ['1', '2', '8', '0', '割る', '3', 'イコール']) await calc.getByRole('button', { name: k, exact: true }).click();
  const face = calc.locator('.num').first();
  await expect(face).toHaveText('426.6666667');
  await awayFrom(page, 'calc');
  await toWidget(page, 'calc');
  await expect(face).toHaveText('426.6666667');
  // The whole answer: 「426」 alone can also be in the random device id of 受け渡し (seen on CI 2026-12-24).
  expect(await saved(page)).not.toContain('426.66');
  await page.reload();
  await expect(w(page, 'calc').locator('.num').first()).toHaveText('0');
});

// ----- 割り勘 -----

test('割り勘: 金額と人数は再読み込みで残る。設定「幹事が払う」で文が変わる', async ({ page }) => {
  await open(page);
  await toWidget(page, 'split');
  const sp = w(page, 'split');
  await sp.getByRole('spinbutton', { name: '合計金額' }).fill('12800');
  await sp.getByRole('spinbutton', { name: '人数', exact: true }).fill('3');
  await expect(sp).toContainText('3人で12,900円・100円多く集まります');
  await page.reload();
  await toWidget(page, 'split');
  await expect(w(page, 'split').getByRole('spinbutton', { name: '合計金額' })).toHaveValue('12800');
  await expect(w(page, 'split').getByRole('spinbutton', { name: '人数', exact: true })).toHaveValue('3');
  await expect(w(page, 'split')).toContainText('4,300');
  const sheet = await settingsOf(page, 'split');
  await sheet.getByRole('button', { name: '幹事が払う' }).click();
  await closeSettings(page);
  await expect(w(page, 'split')).toContainText('幹事は4,400円（200円多く払う）');
  await expect(w(page, 'split')).toContainText('4,200');
  await expect(w(page, 'split')).not.toContainText('多く集まります');
});

test('割り勘: コピーは書けたら「結果をコピーしました」、書けないときは警告（成功と言わない）', async ({ page, context }) => {
  await allowClipboard(context);
  await open(page, { split: { dv: 1, data: { total: '12800', n: 3, unit: 100 }, cfg: { mode: '幹事が払う' } } });
  await toWidget(page, 'split');
  const copy = w(page, 'split').getByRole('button', { name: '結果をコピー' });
  await copy.click();
  await expect(toast(page, '結果をコピーしました')).toBeVisible();
  expect(await readClipboard(page)).toBe('合計12,800円／3人：1人4,200円、幹事4,400円');
  await refuseClipboardWrite(page);
  await copy.click();
  await expect(toast(page, 'コピーできませんでした')).toBeVisible();
  // The warning icon (not the success one).
  await expect(toast(page, 'コピーできませんでした').locator('svg.i path')).toHaveAttribute('d', IC.toastWarn);
  await expect(toast(page, '結果をコピーしました').locator('svg.i path')).toHaveAttribute('d', IC.toastOk);
  await expect(toast(page, '結果をコピーしました')).toHaveCount(1);
});

// ----- 税込・税抜 -----

test('税込・税抜: 向きと税率を選んで再読み込みで残る', async ({ page }) => {
  await open(page);
  await toWidget(page, 'tax');
  const tax = w(page, 'tax');
  await tax.getByRole('button', { name: '税込 → 税抜' }).click();
  await tax.getByRole('button', { name: '8%' }).click();
  await tax.getByRole('spinbutton', { name: '税込の金額' }).fill('1080');
  await expect(tax.locator('.ires')).toContainText('1,000 円');
  await page.reload();
  await toWidget(page, 'tax');
  const t2 = w(page, 'tax');
  await expect(t2.getByRole('button', { name: '税込 → 税抜' })).toHaveAttribute('aria-pressed', 'true');
  await expect(t2.getByRole('button', { name: '8%' })).toHaveAttribute('aria-pressed', 'true');
  await expect(t2.getByRole('spinbutton', { name: '税込の金額' })).toHaveValue('1080');
  await expect(t2.locator('.ires')).toContainText('1,000 円');
});

// ----- パスワード生成 -----

test('パスワード: 長さを変えると文字列が変わる。文字列は localStorage にも書き出しにも無い', async ({ page }) => {
  await open(page);
  await toWidget(page, 'pass');
  const out = w(page, 'pass').locator('output');
  await expect(out).toHaveText(/^.{16}$/);
  const first = (await out.textContent()) ?? '';
  await w(page, 'pass').getByRole('slider', { name: '長さ' }).fill('24');
  await expect(out).toHaveText(/^.{24}$/);
  const pw = (await out.textContent()) ?? '';
  expect(pw).not.toBe(first);
  const exported = await page.evaluate(() => (window as unknown as { __lgdDash: DashHook }).__lgdDash.exportJson());
  for (const s of [first, pw]) {
    expect(await saved(page)).not.toContain(s);
    expect(exported).not.toContain(s);
  }
});

// ----- カラーピッカー -----

test('カラーピッカー: 見本を押すとコードが変わり、再読み込みで残る', async ({ page }) => {
  await open(page);
  await toWidget(page, 'color');
  const code = w(page, 'color').getByRole('button', { name: 'カラーコードをコピー' });
  const before = (await code.textContent()) ?? '';
  await w(page, 'color').getByRole('button', { name: '色相 150' }).click();
  await expect(code).not.toHaveText(before);
  const after = ((await code.textContent()) ?? '').trim();
  expect(after).toMatch(/^#[0-9a-f]{6}$/);
  await page.reload();
  await toWidget(page, 'color');
  await expect(w(page, 'color').getByRole('button', { name: 'カラーコードをコピー' })).toHaveText(after);
});

// ----- 環境音ミキサー -----

test('環境音: 再生 → ボードから外す・一時利用を閉じても鳴ったまま → 新しい版の「再読み込み」の確認に名前が出る', async ({ page, isMobile }) => {
  await open(page);
  await toWidget(page, 'mixer');
  await w(page, 'mixer').getByRole('button', { name: '環境音を再生' }).click();
  await expect(w(page, 'mixer').getByRole('button', { name: '環境音を停止' })).toBeVisible();
  // ボードから外す（desktop はその他メニュー。mobile の長押しは表示テストで見ているので、ここは同じ操作の関数を開発用のフックで呼ぶ）.
  if (isMobile) await page.evaluate(() => { (window as unknown as { __lgdDash: DashHook }).__lgdDash.unplace('mixer'); });
  else {
    await w(page, 'mixer').click({ button: 'right', position: { x: 8, y: 8 } });
    await page.getByRole('menuitem', { name: 'ボードから外す' }).click();
  }
  await expect(page.locator('.w[data-wid="mixer"]')).toHaveCount(0);
  // 置かずに使う: 同じ配置の音が鳴ったまま（ボタンは「環境音を停止」）.
  await page.locator('.nav button[aria-label^="ウィジェット一覧"]').click();
  await page.locator('.sheet.open[aria-label="ウィジェット一覧"]').getByRole('button', { name: 'ウィジェットを追加' }).click();
  await page.locator('.sheet.open[aria-label="ウィジェットを追加"]').getByRole('button', { name: '環境音ミキサーを置かずに使う' }).click();
  await expect(w(page, 'mixer')).toHaveClass(/\btmp\b/);
  await expect(w(page, 'mixer').getByRole('button', { name: '環境音を停止' })).toBeVisible();
  await page.locator('.tmpbar.open').getByRole('button', { name: '戻る' }).click();
  await expect(page.locator('.w[data-wid="mixer"]')).toHaveCount(0);
  // Back on the sheet it came from: close it.
  await page.locator('.sheet.open[aria-label="ウィジェットを追加"]').getByRole('button', { name: '閉じる', exact: true }).click();
  await expect(page.locator('.sheet.open')).toHaveCount(0);
  // 新しい版の帯（開発用のフック）→「再読み込み」: 止まるものの確認に環境音ミキサーの名前.
  await page.evaluate(() => { (window as unknown as { __lgdOverlays: { upd: () => void } }).__lgdOverlays.upd(); });
  await page.locator('.rcv.open').getByRole('button', { name: '再読み込み' }).click();
  const dlg = page.locator('.dlg.open');
  await expect(dlg).toContainText('再読み込みしますか？');
  await expect(dlg).toContainText('環境音ミキサーが止まります');
});

// ----- ミュージック -----

test('ミュージック: 再生 → 別の画面へ移って戻ると、位置が進んでいる', async ({ page }) => {
  await open(page);
  await toWidget(page, 'music');
  const music = w(page, 'music');
  const pos = music.locator('.num span').first();
  await expect(pos).toHaveText('01:12');
  await music.getByRole('button', { name: '再生・一時停止' }).click();
  await expect(music.getByRole('button', { name: '再生・一時停止' })).toHaveAttribute('aria-pressed', 'true');
  await awayFrom(page, 'music');
  await page.clock.runFor(10_000);
  await toWidget(page, 'music');
  await expect(pos).toHaveText(/^01:2[2-4]$/);
  expect(await saved(page)).not.toContain('"pos"');
});

test('実行中の表示（利用者の決定 U5）: ミュージックと環境音が鳴っている間は下部バーの上に出て、「止める」で止まる', async ({ page }) => {
  await open(page);
  const bar = page.locator('.runbar');
  await expect(bar).not.toHaveClass(/open/);
  await toWidget(page, 'music');
  await w(page, 'music').getByRole('button', { name: '再生・一時停止' }).click();
  await toWidget(page, 'mixer');
  await w(page, 'mixer').getByRole('button', { name: '環境音を再生' }).click();
  await expect(bar).toHaveClass(/open/);
  await expect(bar.getByRole('button', { name: 'ミュージック（実行中）を開く' })).toBeVisible();
  await expect(bar.getByRole('button', { name: '環境音（実行中）を開く' })).toBeVisible();
  await bar.locator('.run').filter({ hasText: 'ミュージック' }).getByRole('button', { name: '止める' }).click();
  await expect(bar.getByRole('button', { name: 'ミュージック（実行中）を開く' })).toHaveCount(0);
  await bar.locator('.run').filter({ hasText: '環境音' }).getByRole('button', { name: '止める' }).click();
  await expect(bar).not.toHaveClass(/open/);
  await toWidget(page, 'music');
  await expect(w(page, 'music').getByRole('button', { name: '再生・一時停止' })).toHaveAttribute('aria-pressed', 'false');
});

// ----- スライドショー -----

const slideStatus = (page: Page) => w(page, 'slides').locator('.vh[role="status"]');

test.describe('スライドショー', () => {
  test('自動再生オンで送られる。別の画面にいる間は進まない。止めるボタンで止まる', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, { slides: { cfg: { auto: true, sec: 3 } } });
    await toWidget(page, 'slides');
    await expect(slideStatus(page)).toHaveText('スライド 1 / 4');
    await page.clock.runFor(3_500);
    await expect(slideStatus(page)).toHaveText('スライド 2 / 4');
    await awayFrom(page, 'slides');
    await page.clock.runFor(20_000);
    await toWidget(page, 'slides');
    await expect(slideStatus(page)).toHaveText('スライド 2 / 4');
    await page.clock.runFor(3_500);
    await expect(slideStatus(page)).toHaveText('スライド 3 / 4');
    await w(page, 'slides').getByRole('button', { name: 'スライドの自動再生を一時停止' }).click();
    await expect(w(page, 'slides').getByRole('button', { name: 'スライドを自動再生' })).toBeVisible();
    await page.clock.runFor(20_000);
    await expect(slideStatus(page)).toHaveText('スライド 3 / 4');
    expect(await page.evaluate(() => localStorage.getItem('lgd.v1:w:slides') ?? '')).toContain('"auto":false');
  });

  test('動きを減らす設定（reducedMotion: reduce）: 自動再生オンでも自動で送らない。再生を押したときだけ送る', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, { slides: { cfg: { auto: true, sec: 3 } } });
    await toWidget(page, 'slides');
    const play = w(page, 'slides').getByRole('button', { name: 'スライドを自動再生' });
    await expect(play).toBeVisible();
    await page.clock.runFor(20_000);
    await expect(slideStatus(page)).toHaveText('スライド 1 / 4');
    // The track does not scroll smoothly (scroll-behavior is smooth only with no-preference).
    expect(await w(page, 'slides').locator('.trk').evaluate(el => getComputedStyle(el).scrollBehavior)).toBe('auto');
    await play.click();
    await expect(w(page, 'slides').getByRole('button', { name: 'スライドの自動再生を一時停止' })).toBeVisible();
    await page.clock.runFor(3_500);
    await expect(slideStatus(page)).toHaveText('スライド 2 / 4');
    // A reload: still by default.
    await page.reload();
    await toWidget(page, 'slides');
    await expect(w(page, 'slides').getByRole('button', { name: 'スライドを自動再生' })).toBeVisible();
    await page.clock.runFor(20_000);
    await expect(slideStatus(page)).toHaveText('スライド 1 / 4');
  });
});

// ----- クリップボード履歴 -----

test('クリップボード: 今の内容を保存 → 先頭に出る → 元に戻す。行を押すと「コピーしました」', async ({ page, context }) => {
  await allowClipboard(context);
  await open(page);
  await toWidget(page, 'clip');
  const clip = w(page, 'clip');
  await page.evaluate(() => navigator.clipboard.writeText('e2e で写した文'));
  await clip.getByRole('button', { name: '今の内容を保存' }).click();
  const rows = clip.locator('.cnr');
  await expect(rows.first()).toContainText('e2e で写した文');
  await expect(rows).toHaveCount(5);
  expect(await page.evaluate(() => localStorage.getItem('lgd.v1:w:clip') ?? '')).toContain('e2e で写した文');
  await toast(page, '保存しました').getByRole('button', { name: '元に戻す' }).click();
  await expect(rows).toHaveCount(4);
  await expect(clip).not.toContainText('e2e で写した文');
  await clip.getByRole('button', { name: 'npm run dev をコピー' }).click();
  await expect(toast(page, 'コピーしました')).toBeVisible();
  expect(await readClipboard(page)).toBe('npm run dev');
});

// ----- サイコロ -----

test('サイコロ: 面の数を 20 にすると d20。振ると 1〜20', async ({ page }) => {
  await open(page);
  const sheet = await settingsOf(page, 'dice');
  await sheet.getByRole('button', { name: '20', exact: true }).click();
  await closeSettings(page);
  const dice = w(page, 'dice');
  await expect(dice).toContainText('d20');
  const face = dice.locator('.num').first();
  for (let i = 0; i < 12; i++) {
    await dice.getByRole('button', { name: 'サイコロを振る' }).click();
    const n = Number(await face.textContent());
    expect(Number.isInteger(n) && n >= 1 && n <= 20).toBe(true);
  }
  expect(await page.evaluate(() => localStorage.getItem('lgd.v1:w:dice') ?? '')).toContain('"sides":"20"');
});
