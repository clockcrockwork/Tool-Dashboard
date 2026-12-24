import { expect, test, type Page } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';

/**
 * P5b 見た目の保留の解除（docs/lgd/p5.md「P5b」）: 小さなチップの縁、選択の並びと選択メニュー、脇役のガラス、帯の「…」、
 * バッジと進み具合の色、スマホの知らせの帯の位置、その他メニューの「使い方」。
 */
test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });

type DashHook = {
  g: { gs: Record<string, unknown> };
  ui: Record<string, unknown>;
  layout: { value: { pos: Record<string, { page: number }> } };
  go: (p: number, s: boolean) => void;
};
type Win = { __lgdDash?: DashHook };

async function open(page: Page, placed: string[], widgets: Record<string, unknown> = {}, gs: Record<string, unknown> = {}): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-11-19T10:24:36+09:00'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const kinds = Object.keys(REGISTRY);
  const items: Record<string, string> = {
    'lgd.v1:global': JSON.stringify({
      v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: kinds, gs,
      off: Object.fromEntries(kinds.filter(k => !placed.includes(k)).map(k => [k, true])),
      place: Object.fromEntries(placed.map(k => [k, 'g0'])),
    }),
  };
  for (const [id, data] of Object.entries(widgets)) items['lgd.v1:w:' + id] = JSON.stringify({ v: 1, data });
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('seeded')) return;
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    sessionStorage.setItem('seeded', '1');
  }, items);
  await page.goto('/');
  await expect(page.locator('.dash')).toBeVisible();
}
const w = (page: Page, id: string) => page.locator('.w[data-wid="' + id + '"]');
const menu = (page: Page) => page.locator('.mnuw.open .mnu');
const setUi = (page: Page, o: Record<string, unknown>): Promise<void> => page.evaluate((v) => {
  const d = (window as unknown as Win).__lgdDash;
  if (d) Object.assign(d.ui, v);
}, o);
/** 色を、ブラウザが計算した形（rgb / color）で比べるため、同じ文書の中で変数から作る。 */
const colorOf = (page: Page, v: string): Promise<string> => page.locator('.dash').evaluate((root, val) => {
  const e = document.createElement('i');
  e.style.color = val;
  root.append(e);
  const c = getComputedStyle(e).color;
  e.remove();
  return c;
}, v);
const css = (page: Page, sel: string, prop: string, pseudo?: string): Promise<string> =>
  page.locator(sel).first().evaluate((e, [p, ps]) => getComputedStyle(e, ps || undefined).getPropertyValue(p ?? ''), [prop, pseudo ?? ''] as const);

test('使い方: その他メニューから 1〜2 文を出し、閉じると開いた所へフォーカスが戻る', async ({ page }) => {
  await open(page, ['memo', 'clock']);
  const more = w(page, 'memo').getByRole('button', { name: 'その他の操作' });
  await more.click();
  await menu(page).getByRole('menuitem', { name: '使い方' }).click();
  const dlg = page.getByRole('alertdialog', { name: 'メモの使い方' });
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText(REGISTRY.memo?.help ?? '-');
  await dlg.getByRole('button', { name: '閉じる' }).click();
  await expect(dlg).toBeHidden();
  await expect(more).toBeFocused();
});

test('メモの帯: コード・引用・送るは最初から「…」にあり、選んだ範囲に書式が付いて、文字の欄に戻る', async ({ page, isMobile }) => {
  await open(page, ['memo'], { memo: { text: 'alpha beta', done: {} } });
  const m = w(page, 'memo');
  await expect(m.getByRole('button', { name: '見出し' })).toBeVisible();
  for (const l of ['書式：コード', '書式：引用', 'メモを別の端末へ送る']) await expect(m.getByRole('button', { name: l, includeHidden: true })).toBeHidden();
  // 帯が幅に収まる（減らす前は右のボタンが切れていた）.
  expect(await m.locator('.ab').evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  const ta = m.locator('textarea');
  await ta.click();
  if (isMobile) await expect(m).toHaveClass(/\bbig\b/);
  await ta.evaluate((e: HTMLTextAreaElement) => { e.setSelectionRange(0, 5); });
  await m.getByRole('button', { name: 'その他の操作' }).click();
  await menu(page).getByRole('menuitem', { name: '書式：コード' }).click();
  await expect(ta).toHaveValue('`alpha` beta');
  // The menu gives the focus back to its button unless the action takes it: here the text keeps it (after the timer too).
  await page.evaluate(() => new Promise(r => { setTimeout(r, 50); }));
  await expect(ta).toBeFocused();
});

test('表・スクリプトの帯: 優先度の低いボタンは広くても「…」の中。いまの値は名前に出る', async ({ page }) => {
  await open(page, ['table', 'script']);
  const t = w(page, 'table');
  await t.getByRole('button', { name: '大きく表示' }).click();
  for (const l of ['最後の行を削除', '最後の列を削除', '固定する行の数：1', '書き出す形式：CSV']) await expect(t.getByRole('button', { name: l, includeHidden: true })).toBeHidden();
  await t.getByRole('button', { name: 'その他の操作' }).click();
  await menu(page).getByRole('menuitem', { name: '書き出す形式：CSV' }).click();
  await expect(t.getByRole('button', { name: 'TSVでコピー' })).toBeVisible();
});

// 画面の大きさごとに分ける: 1 つにまとめると 12 回開くことになり、WebKit の CI では制限の 30 秒に届く.
for (const [width, height] of [[390, 844], [390, 664], [1280, 720], [844, 390]] as const) {
  test('「…」のメニューは画面の中に収まり、最後の項目まで押せる。消す項目は先頭に来ない（' + String(width) + '×' + String(height) + '）', async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, ['memo', 'table', 'script']);
    for (const id of ['memo', 'table', 'script']) {
      // 大きく表示の帯から開く（帯が隠れる低い枠でも「…」がある）.
      await setUi(page, { big: id });
      await w(page, id).getByRole('button', { name: 'その他の操作' }).click();
      const box = await menu(page).evaluate((e) => { const r = e.getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right }; });
      expect(box.t, id).toBeGreaterThanOrEqual(0);
      expect(box.b, id).toBeLessThanOrEqual(height);
      expect(box.l, id).toBeGreaterThanOrEqual(0);
      expect(box.r, id).toBeLessThanOrEqual(width);
      const items = menu(page).locator('[data-mi]');
      await expect(items.first(), id).toBeFocused();
      await expect(items.first(), id).not.toHaveText(/削除|消す|外す/);
      await expect(items.last(), id).toHaveText(/ボードから外す/);
      await items.last().click({ trial: true });
      await page.keyboard.press('Escape');
      await expect(menu(page)).toHaveCount(0);
    }
  });
}

test('「…」のメニュー: ボードの途中にあるメモ（上にも下にも入りきらない）でも、画面の中に収まる', async ({ page }) => {
  await open(page, ['clock', 'weather', 'rain', 'todo', 'links', 'memo', 'search']);
  for (const [width, height] of [[390, 844], [390, 664], [1280, 720]] as const) {
    const at = String(width) + 'x' + String(height);
    await page.setViewportSize({ width, height });
    await page.evaluate(() => { const d = (window as unknown as Win).__lgdDash; d?.go(d.layout.value.pos.memo?.page ?? 0, false); });
    await w(page, 'memo').getByRole('button', { name: 'その他の操作' }).click();
    const box = await menu(page).evaluate((e) => { const r = e.getBoundingClientRect(); return { t: r.top, b: r.bottom }; });
    expect.soft(box.t, at).toBeGreaterThanOrEqual(0);
    expect.soft(box.b, at).toBeLessThanOrEqual(height);
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
  }
});

test('設定シートの選択の並びは、どの種類でもシートの幅に収まる。検索先は選択メニュー', async ({ page }) => {
  const kinds = Object.values(REGISTRY).filter(x => x.f.some(f => f.t === 'sg')).map(x => x.id);
  await open(page, kinds);
  const sheet = page.locator('.sheet.open[aria-label="ウィジェットの設定"]');
  // 幅 320px の端末でも（見積もりの基準。`src/app/parts/choice.ts`）.
  const vp = page.viewportSize();
  for (const width of [vp?.width ?? 1280, 320]) {
    await page.setViewportSize({ width, height: vp?.height ?? 720 });
    for (const k of kinds) {
      await setUi(page, { edit: true, sel: k, panel: 'widget', big: null });
      await expect(sheet.locator('.st')).toHaveText(REGISTRY[k]?.n ?? '-');
      const over = await sheet.evaluate((s) => {
        const cs = getComputedStyle(s);
        const inner = s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        return Array.from(s.querySelectorAll<HTMLElement>('.seg')).filter(e => e.offsetWidth > inner + 0.5).map(e => (e.getAttribute('aria-label') ?? '') + ' ' + String(e.offsetWidth) + '/' + String(inner));
      });
      expect(over, k + ' ' + String(width)).toEqual([]);
    }
  }
  await setUi(page, { sel: 'search' });
  await sheet.getByRole('button', { name: /検索先： ?Google/ }).click();
  await page.locator('.mnuw.open .mnu[role="listbox"]').getByRole('option', { name: 'DuckDuckGo' }).click();
  await expect(sheet.getByRole('button', { name: /検索先： ?DuckDuckGo/ })).toBeVisible();
});

test('脇役（検索・クイックリンク）のガラスは沈み、コントラストを上げる設定では戻る。チップの縁は --line', async ({ page }) => {
  await open(page, ['search', 'links', 'clock', 'dice']);
  const bg = (id: string): Promise<string> => css(page, '.w[data-wid="' + id + '"]', 'background-color');
  expect(await bg('search')).toBe(await colorOf(page, 'var(--glass-lo)'));
  expect(await bg('links')).toBe(await bg('search'));
  expect(await bg('clock')).toBe(await colorOf(page, 'var(--glass)'));
  expect(await bg('clock')).not.toBe(await bg('search'));
  expect(await css(page, '.w[data-wid="search"]', 'opacity', '::before')).toBe('0.55');
  // 選んでいない小さなチップだけに縁がある.
  const line = await colorOf(page, 'var(--line)');
  await setUi(page, { edit: true, sel: 'clock', panel: 'widget' });
  const sheet = '.sheet.open[aria-label="ウィジェットの設定"]';
  await expect(page.locator(sheet)).toBeVisible();
  expect(await css(page, sheet + ' .chip.sm:not(.on)', 'box-shadow')).toContain(line);
  expect(await css(page, sheet + ' .chip.sm.on', 'box-shadow')).toBe('none');
  await setUi(page, { edit: false, sel: null, panel: 'none' });
  await page.emulateMedia({ contrast: 'more', reducedMotion: 'reduce' });
  expect(await bg('search')).toBe(await bg('clock'));
  expect(await css(page, '.w[data-wid="search"]', 'box-shadow')).toBe(await css(page, '.w[data-wid="clock"]', 'box-shadow'));
});

test('数の印は赤、進み具合は文字色（アクセントの色を変えても）', async ({ page }) => {
  await open(page, ['clock'], {}, { acc: 1 });
  await setUi(page, { pageLoad: true });
  expect(await css(page, '.pgb div', 'background-color')).toBe(await colorOf(page, 'var(--text)'));
  await page.locator('.nav button[aria-label="全体の設定"]').click();
  const sheet = page.locator('.sheet.open[aria-label="全体の設定"]');
  await sheet.locator('button.dsc', { hasText: '表示テスト' }).click();
  await sheet.getByRole('button', { name: '受信: 文' }).click();
  await expect(page.locator('.nav .bdg')).toHaveText('1');
  expect(await css(page, '.nav .bdg', 'background-color')).toBe(await colorOf(page, 'var(--bad)'));
});

test('知らせの帯: スマホは下部バーの上に積み、時計にもトースト・実行中の表示にも重ならない。広い画面は上の端', async ({ page, isMobile }) => {
  await open(page, ['clock', 'pomo', 'toast']);
  // 受け渡しに2件届いた知らせ（本物と同じ `deliver` から。起動の読み込みで消えないように）と、新しい版.
  await page.evaluate(async () => {
    const url = '/src/widgets/share/status.ts';
    const mod = await import(/* @vite-ignore */ url) as { deliver: (d: unknown, id: string, x: Record<string, string>) => Promise<unknown> };
    const d = (window as unknown as Win).__lgdDash;
    for (const text of ['1件目', '2件目']) await mod.deliver(d, 'share', { kind: 'text', text, dev: 'iPhone', via: '直接' });
    if (d) Object.assign(d.ui, { upd: true, updLater: false });
  });
  const bars = page.locator('.rcv.open');
  await expect(bars).toHaveCount(2);
  const box = async (sel: string): Promise<{ t: number; b: number }> => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { t: r.top, b: r.bottom }; });
  const nav = await box('.nav');
  const [a, b] = await bars.evaluateAll(els => els.map((e) => { const r = e.getBoundingClientRect(); return { t: r.top, b: r.bottom }; }));
  if (!a || !b) throw new Error('two bars');
  if (!isMobile) {
    expect(a.t).toBeLessThan(20);
    expect(b.t).toBeGreaterThan(a.b);
    expect(b.b).toBeLessThan(nav.t);
    return;
  }
  // 下から: 下部バー → 1本目 → 2本目.
  expect(a.b).toBeLessThan(nav.t);
  expect(b.b).toBeLessThan(a.t);
  // 実行中の表示が出たら、その上へ.
  // （通知の許可を先に聞かれないよう、通知は切っておく）
  await page.evaluate(() => { (window as unknown as { __lgdDash?: { setCfg: (id: string, k: string, v: boolean) => void } }).__lgdDash?.setCfg('pomo', 'notify', false); });
  await w(page, 'pomo').getByRole('button', { name: 'スタート・一時停止' }).evaluate((e: HTMLElement) => { e.click(); });
  await expect(page.locator('.runbar.open')).toBeVisible();
  const run = await box('.runbar.open');
  const a2 = await box('.rcv.open');
  expect(run.b).toBeLessThan(nav.t);
  expect(a2.b).toBeLessThan(run.t);
  // 下に出すトースト（設定「表示位置」）は、2本の帯のさらに上.
  await page.evaluate(() => { (window as unknown as { __lgdDash?: { setCfg: (id: string, k: string, v: string) => void; toast: (t: string, k: string) => void } }).__lgdDash?.setCfg('toast', 'pos', '下'); });
  await page.evaluate(() => { (window as unknown as { __lgdDash?: { toast: (t: string, k: string) => void } }).__lgdDash?.toast('試し', 'info'); });
  await expect(page.locator('.toasts.btm .toast')).toBeVisible();
  const top2 = await page.locator('.rcv.open').nth(1).evaluate(e => e.getBoundingClientRect().top);
  expect((await box('.toasts.btm .toast')).b).toBeLessThan(top2);
});
