import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';

/**
 * P4d RSS（docs/lgd/p4.md「P4d RSS」）: 既定は見本で外へ何も送らない。設定「データ」で中継を選び、中継の URL を入れてフィードを
 * 足すと、中継を通して取ったフィードを出す。中継の URL が空なら「接続する」。中継はこのテストでは差し替える（本物へは出ない）.
 */
const T0 = new Date('2026-12-17T10:00:00+09:00');
test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
const RELAY = 'https://lgd-relay.example.workers.dev';

const rssOf = (name: string, n: number): string => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${name}</title>${
  Array.from({ length: n }, (_, i) => `<item><title>${name} の記事 ${String(i + 1)}</title><link>/posts/${String(i + 1)}</link><pubDate>${new Date(T0.getTime() - (i + 1) * 3_600_000).toUTCString()}</pubDate></item>`).join('')
}</channel></rss>`;

type Reply = { status: number; mark: string; body?: string };
type Relay = { calls: { url: URL; origin: string | undefined; cookie: string | undefined }[]; reply: (feed: string) => Reply };
async function relay(context: BrowserContext): Promise<Relay> {
  const r: Relay = { calls: [], reply: feed => ({ status: 200, mark: 'ok', body: rssOf(new URL(feed).hostname, 3) }) };
  await context.route(RELAY + '/**', async (route: Route) => {
    const req = route.request();
    const h = await req.allHeaders();
    const cors = { 'access-control-allow-origin': h['origin'] ?? '*', 'access-control-expose-headers': 'x-lgd-relay', vary: 'Origin' };
    if (req.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: { ...cors, 'x-lgd-relay': 'ok' } }); return; }
    const url = new URL(req.url());
    r.calls.push({ url, origin: h['origin'], cookie: h['cookie'] });
    const x = r.reply(url.searchParams.get('url') ?? '');
    await route.fulfill({ status: x.status, headers: { ...cors, 'x-lgd-relay': x.mark }, contentType: 'application/xml; charset=utf-8', body: x.body ?? '' });
  });
  return r;
}
async function open(page: Page, widgets: Record<string, unknown> = {}): Promise<void> {
  await page.clock.setFixedTime(T0);
  const kinds = ['rss'];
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
  await expect(rss(page)).toBeVisible();
}
const rss = (page: Page) => page.locator('.w[data-wid="rss"]');
const rows = (page: Page) => rss(page).locator('.rss-item');
const sheetOf = (page: Page) => page.locator('.sheet.open[aria-label="ウィジェットの設定"]');
const live = (feeds: string[], relayUrl = RELAY) => ({
  rss: { v: 1, cfg: { fd: '中継', relay: relayUrl }, data: { feed: '', subs: feeds.map((url, i) => ({ id: i + 1, name: '', url })) } },
});
async function settings(page: Page) {
  await page.locator('.nav button[aria-label="ウィジェットを編集"]').click();
  await rss(page).click();
  await expect(sheetOf(page)).toBeVisible();
  return sheetOf(page);
}

test('既定は見本で、中継へは何も送らない（未接続の輪）', async ({ page, context }) => {
  const r = await relay(context);
  await open(page);
  await expect(rss(page).getByRole('button', { name: 'Dev' })).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page)).toHaveCount(4);
  await expect(rss(page).locator('.cdot')).toHaveCount(1);
  // 見本の行はリンクにしない.
  await expect(rss(page).locator('a.rss-link')).toHaveCount(0);
  expect(r.calls).toEqual([]);
});

test('中継を選んで URL が空なら「接続する」。設定で中継とフィードを入れると、そのフィードが出る', async ({ page, context }) => {
  const r = await relay(context);
  await open(page);
  const sheet = await settings(page);
  await sheet.getByRole('group', { name: 'データ' }).getByRole('button', { name: '中継' }).click();
  const stm = rss(page).locator('.stm');
  await expect(stm).toContainText('中継につないでいません');
  await expect(rows(page)).toHaveCount(0);
  await expect(sheet.getByText('ALLOWED_ORIGINS')).toBeVisible();
  // 中継の URL: http は使えない（この端末の localhost だけ）.
  const url = sheet.getByLabel('中継の URL');
  await url.fill('http://relay.example');
  await url.blur();
  await expect(sheet.getByText('https の URL を入れてください')).toBeVisible();
  await url.fill(RELAY);
  await url.blur();
  await expect(stm).toContainText('フィードがありません');
  // フィードを足す（URL を直すまでは取りに行かない）.
  await sheet.getByRole('button', { name: 'フィードを追加' }).click();
  const first = sheet.getByRole('group', { name: 'フィード 1' });
  await expect(first.getByLabel('フィードの URL')).toBeFocused();
  await first.getByLabel('フィードの URL').fill('blog.example.com/feed');
  await first.getByLabel('フィードの URL').blur();
  await expect(first.getByText('http・https のフィードの URL を入れてください')).toBeVisible();
  expect(r.calls).toHaveLength(0);
  await first.getByLabel('フィードの URL').fill('https://blog.example.com/feed');
  await expect(rss(page).getByRole('button', { name: 'blog.example.com' })).toBeVisible();
  await sheet.getByRole('button', { name: 'フィードを追加' }).click();
  const second = sheet.getByRole('group', { name: 'フィード 2' });
  await second.getByLabel('名前').fill('ニュース');
  await second.getByLabel('フィードの URL').fill('https://news.example.org/atom.xml');
  await expect(rss(page).getByRole('button', { name: 'ニュース' })).toBeVisible();
  await expect(rows(page)).toHaveText([/blog\.example\.com の記事 1\s*1h/, /の記事 2\s*2h/, /の記事 3\s*3h/]);
  await expect(rss(page).locator('.cdot')).toHaveCount(0);
  // 中継に送るのはフィードの URL だけ（Cookie は送らない）.
  const last = r.calls.at(-1);
  expect(last?.url.pathname).toBe('/feed');
  expect(last?.origin).toBe(new URL(page.url()).origin);
  expect(last?.cookie).toBeUndefined();
  expect(r.calls.map(c => c.url.searchParams.get('url'))).toContain('https://news.example.org/atom.xml');
  // 行を消すと切替からも消える.
  await second.getByRole('button', { name: 'このフィードを削除' }).click();
  await expect(rss(page).getByRole('button', { name: 'ニュース' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'フィードを追加' }).click();
  await sheet.getByRole('group', { name: 'フィード 2' }).getByLabel('フィードの URL').fill('https://news.example.org/atom.xml');
  // 編集を終えて、切替で2つ目のフィード.
  await sheet.getByRole('button', { name: '設定を閉じる' }).click();
  await page.locator('.nav').getByRole('button', { name: '完了' }).click();
  await rss(page).getByRole('button', { name: 'news.example.org' }).click();
  await expect(rows(page).first()).toContainText('news.example.org の記事 1');
  // フィードの一覧は記録に、中継の URL は設定に保存する.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lgd.v1:w:rss') ?? '')).toContain('https://blog.example.com/feed');
});

test('記事の行を押すと、新しいタブで記事を開く（Referrer を送らない）', async ({ page, context }) => {
  await relay(context);
  await context.route('https://blog.example.com/posts/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>記事</title>' }));
  await open(page, live(['https://blog.example.com/feed']));
  const link = rss(page).locator('a.rss-link').first();
  await expect(link).toHaveAttribute('href', 'https://blog.example.com/posts/1');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  await expect.poll(() => popup.url()).toBe('https://blog.example.com/posts/1');
  await popup.close();
});

test('中継が断ったとき: このページを許していない（ALLOWED_ORIGINS）・つながらない・フィードごとの失敗', async ({ page, context }) => {
  const r = await relay(context);
  r.reply = () => ({ status: 403, mark: 'origin' });
  await open(page, live(['https://blog.example.com/feed', 'https://www.example.net/']));
  const stm = rss(page).locator('.stm');
  await expect(stm).toContainText('中継がこのページを許していません');
  await expect(stm).toContainText('ALLOWED_ORIGINS に ' + new URL(page.url()).origin);
  await expect(rows(page)).toHaveCount(0);
  await stm.getByRole('button', { name: '設定を開く' }).click();
  await expect(sheetOf(page).getByLabel('中継の URL')).toBeVisible();
  // 中継ではない URL（印が無い）→ つながらない。「もう一度」で取り直す.
  r.reply = () => ({ status: 404, mark: 'path' });
  await page.reload();
  await expect(stm).toContainText('中継につながりません');
  // 1つはフィードでない（HTML）・1つは取れる.
  r.reply = feed => (new URL(feed).hostname === 'www.example.net' ? { status: 415, mark: 'notfeed' } : { status: 200, mark: 'ok', body: rssOf('blog', 2) });
  await stm.getByRole('button', { name: 'もう一度' }).click();
  await expect(rows(page)).toHaveCount(2);
  await rss(page).getByRole('button', { name: 'example.net' }).click();
  await expect(rows(page)).toHaveText(['フィードではありませんでした（RSS・Atom を入れてください）']);
});

test('記事の無いフィードは「記事はありません」。オフラインでは取ったフィードを残す', async ({ page, context }) => {
  const r = await relay(context);
  r.reply = () => ({ status: 200, mark: 'ok', body: rssOf('x', 0) });
  await open(page, live(['https://blog.example.com/feed']));
  await expect(rss(page)).toHaveClass(/\bs-empty\b/);
  await expect(rss(page).locator('.stm')).toContainText('記事はありません');
  r.reply = () => ({ status: 200, mark: 'ok', body: rssOf('blog', 3) });
  await page.reload();
  await expect(rows(page)).toHaveCount(3);
  await context.setOffline(true);
  await expect(rss(page).locator('.cdot.offl')).toHaveCount(1);
  await expect(rows(page)).toHaveCount(3);
  await context.setOffline(false);
});
