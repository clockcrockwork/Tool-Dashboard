import { expect, test, type Page, type Route } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';
import { openMeteoFixture } from '../src/widgets/weather/forecast-fixture';

/**
 * P4b 天気・傘（docs/lgd/p4.md）: 既定は見本で外へ何も送らない。設定「データ」で Open-Meteo を選ぶと、その場所の予報を取る。
 * 取得先はこのテストでは差し替える（本物の Open-Meteo へは出ない）。前回の内容・オフライン・失敗・現在地.
 */
const T0 = new Date('2026-11-19T10:24:36+09:00');
test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });

type Api = { calls: URL[]; fail: boolean };
async function api(page: Page): Promise<Api> {
  const a: Api = { calls: [], fail: false };
  await page.route('https://api.open-meteo.com/**', async (route: Route) => {
    a.calls.push(new URL(route.request().url()));
    if (a.fail) await route.fulfill({ status: 503, body: 'down' });
    else await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(openMeteoFixture()) });
  });
  return a;
}
async function open(page: Page, kinds: readonly string[], widgets: Record<string, unknown> = {}): Promise<void> {
  await page.clock.setFixedTime(T0);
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
  for (const k of kinds) await expect(w(page, k)).toBeVisible();
}
const w = (page: Page, id: string) => page.locator(`.w[data-wid="${id}"]`);
const live = (k: string) => ({ [k]: { v: 1, cfg: { fd: 'Open-Meteo' } } });
async function settings(page: Page, id: string) {
  await page.locator('.nav button[aria-label="ウィジェットを編集"]').click();
  await w(page, id).click();
  const sheet = page.locator('.sheet.open[aria-label="ウィジェットの設定"]');
  await expect(sheet).toBeVisible();
  return sheet;
}
const vals = (page: Page) => w(page, 'weather').locator('.wx-val');

test('既定は見本で、Open-Meteo へは何も送らない（未接続の輪）', async ({ page }) => {
  const a = await api(page);
  await open(page, ['weather', 'rain']);
  await expect(vals(page)).toHaveText(['12°', '21°', '14°', '58%']);
  await expect(w(page, 'weather').locator('.cdot')).toHaveCount(1);
  await expect(w(page, 'rain').locator('.cdot')).toHaveCount(1);
  expect(a.calls).toEqual([]);
});

test('設定で Open-Meteo を選ぶと、その場所の予報が出る（出典と、送るものを設定に書く）', async ({ page }) => {
  const a = await api(page);
  await open(page, ['weather', 'rain']);
  const sheet = await settings(page, 'weather');
  await sheet.getByRole('group', { name: 'データ' }).getByRole('button', { name: 'Open-Meteo' }).click();
  await expect(sheet.getByText(/都市の位置を取得先に送ります。.*Open-Meteo\.com（CC BY 4\.0）/)).toBeVisible();
  // 朝（8時）・昼（13時）・夜（19時）と、いまの湿度.
  await expect(vals(page)).toHaveText(['8°', '13°', '19°', '58%']);
  await expect(w(page, 'weather').locator('.cdot')).toHaveCount(0);
  expect(a.calls).toHaveLength(1);
  expect([a.calls[0]?.searchParams.get('latitude'), a.calls[0]?.searchParams.get('longitude')]).toEqual(['35.69', '139.69']);
  // 場所を変えると、その場所で取り直す.
  await sheet.getByRole('button', { name: /場所/ }).click();
  await page.getByRole('option', { name: '札幌' }).click();
  await expect.poll(() => a.calls.length).toBe(2);
  expect(a.calls[1]?.searchParams.get('latitude')).toBe('43.06');
  // 傘はまだ見本のまま（設定は置いた1個ごと）.
  expect(a.calls.every(u => u.searchParams.get('hourly')?.includes('precipitation'))).toBe(true);
  await expect(w(page, 'rain')).toContainText('傘がいります');
  await expect(w(page, 'rain').locator('.cdot')).toHaveCount(1);
});

test('傘も同じ予報から: 降り始めと止む時刻', async ({ page }) => {
  await api(page);
  await open(page, ['rain'], live('rain'));
  await expect(w(page, 'rain')).toContainText('傘がいります');
  await expect(w(page, 'rain')).toContainText('約2時間後、12時ごろに降り始め・15時ごろに止む');
  await expect(w(page, 'rain').locator('.rn-bar')).toHaveCount(12);
  await expect(w(page, 'rain').locator('.cdot')).toHaveCount(0);
});

test('取れなければ失敗（まだ取得できていません）。もう一度で取り直す', async ({ page }) => {
  const a = await api(page);
  a.fail = true;
  await open(page, ['weather'], live('weather'));
  await expect(w(page, 'weather')).toHaveClass(/\bs-err\b/);
  await expect(w(page, 'weather').locator('.stm')).toContainText('取得できませんでした');
  await expect(w(page, 'weather').locator('.stm')).toContainText('まだ取得できていません');
  // 覆いの下にも見本の値を置かない（湿度の欄だけ「—」）.
  await expect(vals(page)).toHaveText(['—']);
  a.fail = false;
  await w(page, 'weather').locator('.stm').getByRole('button', { name: 'もう一度' }).click();
  await expect(w(page, 'weather')).not.toHaveClass(/\bs-err\b/);
  await expect(vals(page)).toHaveText(['8°', '13°', '19°', '58%']);
});

test('失敗のあと、オンラインに戻って自動で取れたら失敗の覆いを外す（review 2026-12-16 #45）', async ({ page, context }) => {
  const a = await api(page);
  a.fail = true;
  await open(page, ['weather', 'rain'], { ...live('weather'), ...live('rain') });
  await expect(w(page, 'weather')).toHaveClass(/\bs-err\b/);
  await expect(w(page, 'rain')).toHaveClass(/\bs-err\b/);
  // 予報が無いままオフライン: 理由を出し、押しても何もできない「もう一度」は出さない。読み上げも「前回の内容」と言わない.
  await context.setOffline(true);
  await expect(w(page, 'weather').locator('.stm')).toContainText('オフラインです');
  await expect(w(page, 'weather').locator('.stm').getByRole('button')).toHaveCount(0);
  await expect(w(page, 'weather').locator('.cdot + .vh')).toHaveText('オフラインです');
  a.fail = false;
  const before = a.calls.length;
  await context.setOffline(false);
  await expect.poll(() => a.calls.length).toBeGreaterThan(before);
  for (const k of ['weather', 'rain']) await expect(w(page, k)).not.toHaveClass(/\bs-err\b/);
  await expect(vals(page)).toHaveText(['8°', '13°', '19°', '58%']);
});

test('取得先の URL が使えないときは理由と「設定を開く」', async ({ page }) => {
  const a = await api(page);
  await open(page, ['weather'], { weather: { v: 1, cfg: { fd: 'Open-Meteo', api: 'http://plain.example/x' } } });
  const stm = w(page, 'weather').locator('.stm');
  await expect(stm).toContainText('取得先の URL を使えません');
  await stm.getByRole('button', { name: '設定を開く' }).click();
  await expect(page.locator('.sheet.open[aria-label="ウィジェットの設定"]')).toBeVisible();
  expect(a.calls).toHaveLength(0);
});

test('オフラインでは前回の内容を塗った点で残し、再読み込みしても端末に残した予報を出す', async ({ page, context }) => {
  const a = await api(page);
  await open(page, ['weather'], live('weather'));
  await expect(vals(page)).toHaveText(['8°', '13°', '19°', '58%']);
  await context.setOffline(true);
  await expect(w(page, 'weather').locator('.cdot.offl')).toHaveCount(1);
  await expect(vals(page)).toHaveText(['8°', '13°', '19°', '58%']);
  await context.setOffline(false);
  // 端末に残した予報（書き出しの区画 lgd.v1: には入らない）.
  const keys = await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes('wx')));
  expect(keys).toEqual(['lgd.rt:wx']);
  a.fail = true;
  await page.reload();
  await expect(vals(page)).toHaveText(['8°', '13°', '19°', '58%']);
});

test('現在地: 許可されていれば、丸めた位置で取る', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 34.98765, longitude: 135.75891 });
  const a = await api(page);
  await open(page, ['weather'], { weather: { v: 1, cfg: { fd: 'Open-Meteo', loc: '現在地' } } });
  await expect.poll(() => a.calls.map(u => u.searchParams.get('latitude'))).toContain('34.99');
  const last = a.calls.at(-1);
  expect([last?.searchParams.get('latitude'), last?.searchParams.get('longitude')]).toEqual(['34.99', '135.76']);
  // 位置が分かるまで待つので、先に東京の座標では取らない（review 2026-12-16 #45）.
  expect(a.calls.map(u => u.searchParams.get('latitude'))).toEqual(['34.99']);
  await expect(vals(page)).toHaveText(['8°', '13°', '19°', '58%']);
});
