import { expect, test, type Page } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';
import { domCounters, perfMetrics, probeInit, probeRead, probeReset, type ProbeCounts } from './support/idle-probe';

/**
 * #30 何も起きなければ何もしない（docs/lgd/idle.md）. 代表の画面で、待っている間・1つを操作したとき・開け閉めを繰り返したときに、
 * 余計な描き直し・通信・timer・描画フレームが起きず、listener・timer・observer が増え続けないことを確かめる。
 * 速さの目標値（0% CPU など）は決めない。見るのは「関係のない所が動かない」「増え続けない」だけ。
 * Chromium だけ（CDP の GC と DOM の数、開発用のビルドの描き直しの数を使う）。時刻・通知の実行が続くことは
 * time-widgets.spec.ts と src/app/runtime/*.test.ts が確かめる。
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'CDP (GC と DOM の数) は Chromium だけ');
test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
/** 待っている間の計測は、ページの時計を分の途中（10:24:10）から進める（3秒の間に分が変わって結果が揺れないように）. */
const T0 = new Date('2026-11-19T10:24:10+09:00');

const ALL = Object.keys(REGISTRY);
const HOME = { v: 1, tourDone: true };
/** 51種をすべて1つのボードに置いた状態（画面は何枚かに分かれる）. */
const ALL51 = { v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: ALL, off: {}, place: Object.fromEntries(ALL.map(k => [k, 'g0'])) };
type Hook = {
  layout: { value: { pos: Record<string, { page: number }> } };
  go: (p: number, smooth: boolean) => void; next: () => void; prev: () => void;
  openWidget: (id: string) => void; openPanel: (p: string) => void; closePanel: () => void;
  ui: Record<string, unknown>;
};

async function open(page: Page, global: object, widgets: Record<string, object> = {}): Promise<string[]> {
  await page.addInitScript(probeInit);
  const items: Record<string, string> = { 'lgd.v1:global': JSON.stringify(global) };
  for (const [id, sec] of Object.entries(widgets)) items['lgd.v1:w:' + id] = JSON.stringify({ v: 1, ...sec });
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('seeded')) return;
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    sessionStorage.setItem('seeded', '1');
  }, items);
  await page.goto('/');
  await expect(page.locator('.dash')).toBeVisible();
  // 開発用のサーバーは部品を必要になったときに読み込むので、読み込みが終わってから測る
  await page.waitForLoadState('networkidle');
  const reqs: string[] = [];
  page.on('request', (r) => { reqs.push(r.url()); });
  return reqs;
}
async function toWidget(page: Page, kind: string): Promise<void> {
  await page.evaluate((k) => {
    const d = (window as unknown as { __lgdDash: Hook }).__lgdDash;
    d.go(d.layout.value.pos[k]?.page ?? 0, false);
  }, kind);
  await expect(page.locator('.w[data-wid="' + kind + '"]')).toBeInViewport();
}
const keys = (r: Record<string, number>): string[] => Object.keys(r).sort();

for (const [name, global, clockShown] of [['ホーム（最初の7種）', HOME, true], ['51種すべてを置いたボードの1画面目', ALL51, true]] as const) {
  test('待っている間: ' + name + ' — 動くのは時計の毎秒だけ。通信・描画フレーム・他のウィジェットの描き直しは無い', async ({ page }) => {
    await page.clock.install({ time: T0 });
    const reqs = await open(page, global);
    await page.clock.runFor(1500);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const m0 = await perfMetrics(cdp);
    await probeReset(page);
    reqs.length = 0;
    await page.clock.runFor(3000);
    await page.waitForTimeout(300);
    const c: ProbeCounts = await probeRead(page);
    const m1 = await perfMetrics(cdp);
    test.info().annotations.push({ type: 'idle 3s', description: JSON.stringify({ renders: c.renders, intervalsFired: c.intervalsFired, timeoutsFired: c.timeoutsFired, rafFired: c.rafFired, scriptMs: Math.round(((m1.ScriptDuration ?? 0) - (m0.ScriptDuration ?? 0)) * 1000), taskMs: Math.round(((m1.TaskDuration ?? 0) - (m0.TaskDuration ?? 0)) * 1000), layouts: (m1.LayoutCount ?? 0) - (m0.LayoutCount ?? 0) }) });
    expect(reqs).toEqual([]);
    expect(c.rafFired).toBe(0);
    expect(c.timeoutFrom).toEqual([]);
    // 毎秒の時刻（DashboardRoot の1本）だけ
    expect(c.intervalsFired).toBeLessThanOrEqual(4);
    expect(keys(c.mutated)).toEqual(clockShown ? ['clock'] : []);
    expect(keys(c.renders)).toEqual(clockShown ? ['ClockWidget#clock', 'WidgetFrame'] : []);
  });
}

test('待っている間: 時計の無い画面（51種のボードの2画面目）では、何も描き直さない（止まっているポモドーロも）', async ({ page }) => {
  await page.clock.install({ time: T0 });
  await open(page, ALL51);
  await page.evaluate(() => { (window as unknown as { __lgdDash: Hook }).__lgdDash.go(1, false); });
  await page.clock.runFor(1500);
  await probeReset(page);
  await page.clock.runFor(3000);
  await page.waitForTimeout(300);
  const c = await probeRead(page);
  expect(c.renders).toEqual({});
  expect(c.mutated).toEqual({});
});

test('待っている間: 51種のボードのどの画面でも、描き直すのは実際に動いているもの（秒の時計・自動で進むスライド）だけ', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: T0 });
  await open(page, ALL51);
  const last = await page.evaluate(() => Math.max(...Object.values((window as unknown as { __lgdDash: Hook }).__lgdDash.layout.value.pos).map(p => p.page)));
  const seen: Record<string, number> = {};
  const spans: string[] = [];
  for (let p = 0; p <= last; p++) {
    await page.evaluate((i) => { (window as unknown as { __lgdDash: Hook }).__lgdDash.go(i, false); }, p);
    await page.waitForLoadState('networkidle');
    await page.clock.runFor(1500);
    // 分の変わり目（世界時計などが正しく描き直す）を測る窓に入れない: 残りが足りなければ次の分の1秒あとまで進めてから測る.
    const left = await page.evaluate(() => 60_000 - (Date.now() % 60_000));
    if (left < 4000) await page.clock.runFor(left + 1000);
    const from = await page.evaluate(() => new Date().toTimeString().slice(0, 8));
    await probeReset(page);
    await page.clock.runFor(3000);
    await page.waitForTimeout(200);
    const r = (await probeRead(page)).renders;
    spans.push(`${p}: ${from}–${await page.evaluate(() => new Date().toTimeString().slice(0, 8))} ${JSON.stringify(r)}`);
    for (const [k, n] of Object.entries(r)) seen[k] = (seen[k] ?? 0) + n;
  }
  test.info().annotations.push({ type: 'renders over every screen (3s each)', description: JSON.stringify(seen) });
  test.info().annotations.push({ type: 'samples (screen: from–to renders)', description: spans.join('\n') });
  expect(keys(seen).filter(k => !['ClockWidget#clock', 'SlidesWidget#slides', 'WidgetFrame'].includes(k))).toEqual([]);
});

test('秒を出さない時計は、分が変わったときだけ描き直す', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-19T10:24:10+09:00') });
  await open(page, HOME, { clock: { cfg: { sec: false } } });
  const clock = page.locator('.w[data-wid="clock"]');
  await expect(clock).toContainText('10:24');
  await probeReset(page);
  await page.clock.runFor(30_000);
  expect((await probeRead(page)).renders).toEqual({});
  await page.clock.runFor(30_000);
  await expect(clock).toContainText('10:25');
  expect((await probeRead(page)).renders).toEqual({ 'ClockWidget#clock': 1, WidgetFrame: 1 });
});

test('1つを操作したとき: そのウィジェット（と、その記録を読むもの）だけが描き直される', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-19T10:24:36+09:00'));
  await open(page, ALL51);
  await toWidget(page, 'counter');
  await page.waitForTimeout(500);
  await probeReset(page);
  await page.locator('.w[data-wid="counter"]').getByRole('button', { name: '増やす' }).first().click();
  await page.waitForTimeout(500);
  let c = await probeRead(page);
  expect(keys(c.renders)).toEqual(['CounterWidget#counter', 'WidgetFrame']);
  expect(keys(c.mutated)).toEqual(['counter']);

  await toWidget(page, 'todo');
  await page.waitForTimeout(500);
  await probeReset(page);
  await page.getByRole('textbox', { name: 'TODOを追加' }).fill('牛乳');
  await page.getByRole('textbox', { name: 'TODOを追加' }).press('Enter');
  await page.waitForTimeout(500);
  c = await probeRead(page);
  // ドーナツは TODO の「済み/全部」を読む（プロトタイプ `todoRatio`）ので一緒に変わる（表示部品 DonutView も、P4a）。それ以外は変わらない
  expect(keys(c.renders)).toEqual(['DonutView', 'DonutWidget#donut', 'TodoWidget#todo', 'WidgetFrame']);
  expect(keys(c.mutated)).toEqual(['donut', 'todo']);
});

test('開け閉めを繰り返しても、DOM・listener・timer・observer・描画フレームが増えない', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, HOME);
  const cdp = await page.context().newCDPSession(page);
  const cycle = (): Promise<void> => page.evaluate(async () => {
    const d = (window as unknown as { __lgdDash: Hook }).__lgdDash;
    const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 30); });
    // 置かずに使う（一時利用）で開いて閉じる = 部品の mount と unmount
    for (const k of ['pomo', 'music', 'meter', 'sun', 'rss', 'slides', 'stopwatch', 'table', 'chat', 'sketch']) {
      d.openWidget(k); await tick();
      Object.assign(d.ui, { big: null, temp: null, ret: null }); await tick();
    }
    d.next(); await tick(); d.prev(); await tick();
    d.openPanel('global'); await tick(); d.closePanel(); await tick();
    d.ui.edit = true; await tick(); d.ui.edit = false; await tick();
    d.ui.big = 'memo'; await tick(); d.ui.big = null; await tick();
  });
  const snap = async () => {
    await page.waitForTimeout(400);
    const c = await probeRead(page);
    return { ...(await domCounters(cdp)), iv: c.liveIntervals, to: c.liveTimeouts, raf: c.pendingRaf, obs: c.liveObservers, wd: c.winDocListeners };
  };
  await cycle();
  const a = await snap();
  for (let i = 0; i < 10; i++) await cycle();
  const b = await snap();
  test.info().annotations.push({ type: 'leak (1 cycle → 11 cycles)', description: JSON.stringify({ a, b }) });
  // 1周で10種の部品（数百のノード）を作って壊す。漏れていれば10周で数千増える。文字のノードの揺れ（数個）は許す
  expect(b.nodes).toBeLessThanOrEqual(a.nodes + 50);
  expect(b.jsEventListeners).toBeLessThanOrEqual(a.jsEventListeners);
  expect({ iv: b.iv, to: b.to, raf: b.raf, obs: b.obs, wd: b.wd }).toEqual({ iv: a.iv, to: a.to, raf: a.raf, obs: a.obs, wd: a.wd });
});
