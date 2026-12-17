import { expect, test, type Page, type Route } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';

/**
 * P4c GitHub PR（docs/lgd/p4.md）: 既定は見本で外へ何も送らない。設定「データ」で GitHub を選び、リポジトリ（owner/repo）を入れると
 * その PR を出す。トークンはこの端末にだけ置き、書き出しには入らない。取得先はこのテストでは差し替える（本物の GitHub へは出ない）.
 */
const T0 = new Date('2026-12-16T10:00:00+09:00');
test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
const TOKEN = 'github_pat_' + 'Test0123456789abcdefXYZ';

const PULLS = [
  { number: 12, title: '天気の取得を表示中だけに', state: 'open', draft: false, merged_at: null, requested_reviewers: [{ login: 'a' }], requested_teams: [] },
  { number: 11, title: '書き出しの確認', state: 'open', draft: true, merged_at: null, requested_reviewers: [], requested_teams: [] },
  { number: 10, title: '閉じただけの PR', state: 'closed', draft: false, merged_at: null, requested_reviewers: [], requested_teams: [] },
  { number: 9, title: 'Dependabot の設定', state: 'closed', draft: false, merged_at: '2026-12-15T00:00:00Z', requested_reviewers: [], requested_teams: [] },
  { number: 8, title: '直書きの style をなくす', state: 'open', draft: false, merged_at: null, requested_reviewers: [], requested_teams: [] },
];

type Api = { calls: { url: URL; auth: string | undefined }[]; status: number; headers: Record<string, string>; body: unknown };
async function api(page: Page): Promise<Api> {
  const a: Api = { calls: [], status: 200, headers: {}, body: PULLS };
  await page.route('https://api.github.com/**', async (route: Route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }); return; }
    a.calls.push({ url: new URL(req.url()), auth: (await req.allHeaders())['authorization'] });
    await route.fulfill({ status: a.status, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-ratelimit-remaining, x-ratelimit-reset, retry-after', ...a.headers }, contentType: 'application/json', body: JSON.stringify(a.body) });
  });
  return a;
}
async function open(page: Page, widgets: Record<string, unknown> = {}): Promise<void> {
  await page.clock.setFixedTime(T0);
  const kinds = ['github'];
  const g = JSON.stringify({
    v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: Object.keys(REGISTRY),
    off: Object.fromEntries(Object.keys(REGISTRY).filter(k => !kinds.includes(k)).map(k => [k, true])),
    place: Object.fromEntries(kinds.map(k => [k, 'g0'])),
  });
  await page.addInitScript(([s, ws]) => {
    if (sessionStorage.getItem('seeded')) return;
    localStorage.setItem('lgd.v1:global', s);
    for (const [k, v] of Object.entries(JSON.parse(ws) as Record<string, unknown>)) localStorage.setItem('lgd.v1:w:' + k, JSON.stringify(v));
    sessionStorage.setItem('seeded', '1');
  }, [g, JSON.stringify(widgets)] as const);
  await page.goto('/');
  await expect(gh(page)).toBeVisible();
}
const gh = (page: Page) => page.locator('.w[data-wid="github"]');
const live = (repo: string) => ({ github: { v: 1, cfg: { fd: 'GitHub', repo } } });
async function settings(page: Page) {
  await page.locator('.nav button[aria-label="ウィジェットを編集"]').click();
  await gh(page).click();
  const sheet = page.locator('.sheet.open[aria-label="ウィジェットの設定"]');
  await expect(sheet).toBeVisible();
  return sheet;
}
const titles = (page: Page) => gh(page).locator('.row .tt');

test('既定は見本で、GitHub へは何も送らない（未接続の輪）', async ({ page }) => {
  const a = await api(page);
  await open(page);
  await expect(titles(page)).toHaveCount(4);
  await expect(gh(page).locator('.cdot')).toHaveCount(1);
  expect(a.calls).toEqual([]);
});

test('設定で GitHub を選び、リポジトリを入れるとその PR が出る（閉じただけの PR は出さない）', async ({ page }) => {
  const a = await api(page);
  await open(page);
  const sheet = await settings(page);
  await sheet.getByRole('group', { name: 'データ' }).getByRole('button', { name: 'GitHub' }).click();
  // リポジトリがまだ無い: 理由を出し、取りに行かない.
  await expect(gh(page).locator('.stm')).toContainText('リポジトリを入れてください');
  expect(a.calls).toHaveLength(0);
  const repo = sheet.getByLabel('リポジトリ（owner/repo）');
  await repo.fill('https://github.com/clockcrockwork/example');
  await repo.blur();
  await expect(titles(page)).toHaveText(['天気の取得を表示中だけに', '書き出しの確認', 'Dependabot の設定', '直書きの style をなくす']);
  await expect(gh(page).locator('.row .cap')).toHaveText(['Review', 'Draft', 'Merged', 'Open']);
  await expect(gh(page).locator('.cdot')).toHaveCount(0);
  expect(a.calls).toHaveLength(1);
  const u = a.calls[0]!.url;
  expect(u.pathname).toBe('/repos/clockcrockwork/example/pulls');
  expect(Object.fromEntries(u.searchParams)).toEqual({ state: 'all', sort: 'updated', direction: 'desc', per_page: '20' });
  // トークンが無ければ認証のヘッダーは送らない.
  expect(a.calls[0]!.auth).toBeUndefined();
});

test('トークンは端末にだけ保存して GitHub に送り、書き出しには入らない。消すと送らない', async ({ page }) => {
  const a = await api(page);
  await open(page, live('o/r'));
  await expect(titles(page)).toHaveCount(4);
  const sheet = await settings(page);
  const field = sheet.getByLabel('トークン（任意）');
  await field.fill('not a token');
  await field.blur();
  await expect(sheet.getByText('トークンの形ではありません')).toBeVisible();
  await expect(sheet.getByRole('button', { name: '保存' })).toBeDisabled();
  await field.fill(TOKEN);
  await sheet.getByRole('button', { name: '保存' }).click();
  // 入れ直すと取り直す。保存したトークンは画面に書き戻さない.
  await expect.poll(() => a.calls.at(-1)?.auth).toBe('Bearer ' + TOKEN);
  await expect(field).toHaveValue('');
  await expect(field).toHaveAttribute('placeholder', /保存済み/);
  const kept = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k) ?? ''])));
  expect(kept['lgd.rt:gh']).toBe(TOKEN);
  for (const [k, v] of Object.entries(kept)) if (k.startsWith('lgd.v1:')) expect(v).not.toContain(TOKEN);
  const file = await page.evaluate(async () => (await (window as unknown as { __lgdDash?: { exportAll: () => Promise<{ text: string }> } }).__lgdDash?.exportAll())?.text ?? '');
  expect(file).toContain('o/r');
  expect(file).not.toContain(TOKEN);
  // 消す.
  const n = a.calls.length;
  await sheet.getByRole('button', { name: '消す' }).click();
  await expect.poll(() => a.calls.length).toBeGreaterThan(n);
  expect(a.calls.at(-1)?.auth).toBeUndefined();
  expect(await page.evaluate(() => localStorage.getItem('lgd.rt:gh'))).toBeNull();
});

test('ほかのタブでトークンを消すと、開いたままのタブも送らない（review 2026-12-16 #46）', async ({ page, context }) => {
  const a = await api(page);
  await open(page, live('o/r'));
  const sheet = await settings(page);
  await sheet.getByLabel('トークン（任意）').fill(TOKEN);
  await sheet.getByRole('button', { name: '保存' }).click();
  await expect.poll(() => a.calls.at(-1)?.auth).toBe('Bearer ' + TOKEN);
  // もう1つのタブで「消す」.
  const other = await context.newPage();
  await other.clock.setFixedTime(T0);
  await other.goto('/');
  await other.locator('.nav button[aria-label="ウィジェットを編集"]').click();
  await other.locator('.w[data-wid="github"]').click();
  const sheet2 = other.locator('.sheet.open[aria-label="ウィジェットの設定"]');
  await sheet2.getByRole('button', { name: '消す' }).click();
  await other.close();
  // 開いたままのタブ: 欄は「保存済み」でなくなり、取り直しは Authorization を付けない.
  await expect(sheet.getByRole('button', { name: '消す' })).toHaveCount(0);
  await expect(sheet.getByLabel('トークン（任意）')).toHaveAttribute('placeholder', 'github_pat_…');
  await expect.poll(() => a.calls.at(-1)?.auth ?? 'none').toBe('none');
  const n = a.calls.length;
  await sheet.getByLabel('リポジトリ（owner/repo）').fill('o/other');
  await expect.poll(() => a.calls.length).toBeGreaterThan(n);
  expect(a.calls.at(-1)?.url.pathname).toBe('/repos/o/other/pulls');
  expect(a.calls.at(-1)?.auth).toBeUndefined();
});

test('取れない理由: 見つからない・トークン・回数の上限。理由ごとに「設定を開く」か、待つ', async ({ page }) => {
  const a = await api(page);
  a.status = 404;
  a.body = { message: 'Not Found' };
  await open(page, live('o/private'));
  const stm = gh(page).locator('.stm');
  await expect(stm).toContainText('リポジトリが見つかりません');
  await expect(stm).toContainText('非公開ならトークンが要ります');
  // 覆いの下に見本の行を置かない.
  await expect(titles(page)).toHaveCount(0);
  await stm.getByRole('button', { name: '設定を開く' }).click();
  const sheet = page.locator('.sheet.open[aria-label="ウィジェットの設定"]');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByLabel('トークン（任意）')).toBeVisible();
  // 期限切れのトークン.
  a.status = 401;
  a.body = { message: 'Bad credentials' };
  await sheet.getByLabel('トークン（任意）').fill(TOKEN);
  await sheet.getByRole('button', { name: '保存' }).click();
  await expect(stm).toContainText('トークンを使えません');
  // 回数の上限: 戻る時刻（11:00）。押しても何もできないボタンは出さない（トークンを消すと取り直す）.
  a.status = 403;
  a.headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(T0.getTime() / 1000) + 3600) };
  a.body = { message: 'API rate limit exceeded' };
  await sheet.getByRole('button', { name: '消す' }).click();
  await expect(stm).toContainText('取得の回数の上限です');
  await expect(stm).toContainText('11:00に戻ります。トークンを入れると上限が上がります');
  await expect(stm.getByRole('button')).toHaveCount(0);
});

test('PR が無ければ「プルリクエストはありません」。オフラインでは前回の内容を残す', async ({ page, context }) => {
  const a = await api(page);
  a.body = [];
  await open(page, live('o/r'));
  await expect(gh(page)).toHaveClass(/\bs-empty\b/);
  await expect(gh(page).locator('.stm')).toContainText('プルリクエストはありません');
  a.body = PULLS;
  await page.reload();
  await expect(titles(page)).toHaveCount(4);
  await context.setOffline(true);
  await expect(gh(page).locator('.cdot.offl')).toHaveCount(1);
  await expect(titles(page)).toHaveCount(4);
  await context.setOffline(false);
});
