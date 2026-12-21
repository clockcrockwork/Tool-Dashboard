import { expect, test, type Page } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';

/**
 * P4e スクリプトの実行環境（#16、利用者の決定 2026-12-21）: コードは**同じ realm で動かない**（sandbox の iframe＋Worker、オリジンは
 * "null"、通信は CSP で止める）。**上限で止まる**（時間切れ・強制停止で iframe ごと捨てる。無限ループでも）。**読み込んだコードは確かめる
 * まで動かない**（▶ は中身を見せる確かめる画面、Alt+数字の対象にしない。確かめたものは端末の `lgd.rt:scr` に覚え、書き出しに入らない）。
 */
type DashHook = {
  layout: { value: { pos: Record<string, { page: number }> } };
  go: (p: number, s: boolean) => void;
  setCfg: (id: string, k: string, v: string) => boolean;
  exportAll: () => Promise<{ text: string }>;
  importAll: (t: string) => Promise<{ ok: boolean }>;
  records: { settled: () => Promise<void> } | null;
};

async function open(page: Page): Promise<void> {
  const items: Record<string, string> = {
    'lgd.v1:global': JSON.stringify({
      v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: Object.keys(REGISTRY),
      off: Object.fromEntries(Object.keys(REGISTRY).filter(k => k !== 'script').map(k => [k, true])),
      place: { script: 'g0' },
    }),
  };
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('seeded')) return;
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    sessionStorage.setItem('seeded', '1');
  }, items);
  await page.goto('/');
  await expect(page.locator('.dash')).toBeVisible();
  await page.evaluate(() => {
    const d = (window as unknown as { __lgdDash?: DashHook }).__lgdDash;
    const p = d?.layout.value.pos.script;
    if (d && p) d.go(p.page, false);
  });
  await expect(sw(page)).toBeInViewport();
}
const sw = (page: Page) => page.locator('.w[data-wid="script"]');
const st = (page: Page) => sw(page).locator('[role="status"]');
const chip = (page: Page, n: string) => sw(page).locator('.tgts button', { hasText: n });
const dlg = (page: Page) => page.locator('dialog.dlg.open');
/** The front view with the code field (on a phone the widget shows no code field: 「コードを開く」). */
async function front(page: Page): Promise<void> {
  await sw(page).getByRole('button', { name: /^(大きく表示|コードを開く)$/ }).click();
  await expect(sw(page)).toHaveClass(/\bbig\b/);
}
const frames = (page: Page): Promise<number> => page.evaluate(() => document.querySelectorAll('iframe[sandbox]').length);

/** Replaces the scripts by those of an export file (what someone else's export would bring). */
async function importScripts(page: Page, items: Record<string, unknown>[]): Promise<void> {
  const ok = await page.evaluate(async (its) => {
    const d = (window as unknown as { __lgdDash?: DashHook }).__lgdDash;
    if (!d) return false;
    await d.records?.settled();
    const o = JSON.parse((await d.exportAll()).text) as { records?: Record<string, unknown> };
    o.records = { ...(o.records ?? {}), 'script:scripts': { v: 1, sel: its[0]?.id ?? null, items: its } };
    return (await d.importAll(JSON.stringify(o))).ok;
  }, items);
  expect(ok).toBe(true);
}

test.describe('スクリプトの実行環境（P4e）', () => {
  test('見本はそのまま実行でき、ログ・結果・エラーの行が出る（コードは別の realm で動く）', async ({ page }) => {
    await open(page);
    await front(page);
    await chip(page, 'URLを分解').click();
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    await expect(st(page)).toHaveText(/^完了 /);
    await expect(sw(page).locator('.jlg.log .x')).toHaveText('ホスト example.com');
    await expect(sw(page).locator('.jlg.res .x')).toHaveText('q = liquid glass\nlang = ja');
    await expect(sw(page).locator('.jlg.res .m')).toHaveText('文字列・26文字');
    // The sandbox is gone once the run ended.
    expect(await frames(page)).toBe(0);
    await chip(page, 'エラーの例').click();
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    await expect(st(page)).toHaveText('4行目でエラー');
    await expect(sw(page).locator('.jlg.log .x')).toHaveText('件数 3');
    await expect(sw(page).locator('.jlg.err .x')).toContainText(/^4行目\u3000ReferenceError: .*sep/);
    await expect(sw(page).getByRole('button', { name: '4行目へ' })).toBeVisible();
  });

  test('書き方の誤りは行と「SyntaxError」。通信と保存先には届かない', async ({ page }) => {
    // What reaches the network layer (a request the CSP refuses is reported as failed with 「csp」 before that).
    const sent: string[] = [];
    await page.context().route((u) => u.hostname === 'example.org', async (route) => { sent.push(route.request().url()); await route.fulfill({ status: 200, body: 'x' }); });
    page.on('requestfinished', (r) => { if (new URL(r.url()).hostname === 'example.org') sent.push('finished ' + r.url()); });
    await open(page);
    await front(page);
    const code = sw(page).locator('textarea.jsta');
    await code.fill('const a = 1;\n\nconst b = ;');
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    await expect(st(page)).toHaveText('3行目でエラー');
    await expect(sw(page).locator('.jlg.err .x')).toContainText(/^3行目\u3000SyntaxError/);
    await code.fill([
      'const out = [];',
      'try { await fetch("https://example.org/a"); out.push("fetch"); } catch (e) { out.push("fetch:" + e.name); }',
      'out.push(await new Promise((ok) => { try { const x = new XMLHttpRequest(); x.open("GET", "https://example.org/b"); x.onload = () => ok("xhr"); x.onerror = () => ok("xhr:error"); x.send(); } catch (e) { ok("xhr:" + e.name); } }));',
      'try { importScripts("https://example.org/c.js"); out.push("import"); } catch (e) { out.push("import:" + e.name); }',
      'try { indexedDB.open("x"); out.push("idb"); } catch (e) { out.push("idb:" + e.name); }',
      'out.push(typeof localStorage, typeof document, self.origin);',
      'return out.join(" ");',
    ].join('\n'));
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    await expect(st(page)).toHaveText(/^完了 /);
    const res = await sw(page).locator('.jlg.res .x').textContent();
    expect(res).toMatch(/^fetch:TypeError xhr:\S+ import:NetworkError idb:SecurityError undefined undefined null$/);
    expect(sent).toEqual([]);
  });

  test('無限ループも強制停止・時間切れで止まり、続けて実行できる', async ({ page }) => {
    await open(page);
    await front(page);
    const code = sw(page).locator('textarea.jsta');
    await code.fill('while (true) {}');
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    await expect(st(page)).toHaveText(/^実行中 /);
    expect(await frames(page)).toBe(1);
    await sw(page).getByRole('button', { name: '強制停止' }).click();
    await expect(st(page)).toHaveText('強制停止しました');
    expect(await frames(page)).toBe(0);
    // The limit (設定「実行時間の上限」 5秒).
    await page.evaluate(() => { (window as unknown as { __lgdDash?: DashHook }).__lgdDash?.setCfg('script', 'limit', '5秒'); });
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    await expect(st(page)).toHaveText(/^実行中 /);
    await expect(sw(page).locator('.jlg.err .x')).toHaveText('時間切れ: 5秒で止めました（上限は設定で変更）', { timeout: 10_000 });
    expect(await frames(page)).toBe(0);
    // The page was never blocked, and the next run works.
    await code.fill('await sleep(30);\nreturn [1, 2].map(x => x * 2);');
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    await expect(sw(page).locator('.jlg.res .x')).toHaveText('[2, 4]');
    await expect(sw(page).locator('.jlg.res .m')).toHaveText('配列');
  });

  test('読み込んだコードは、中身を見て「実行する」を押すまで動かない。Alt+数字の対象にもしない', async ({ page }) => {
    await open(page);
    await importScripts(page, [
      { id: 'x1', n: '外から', key: 'Alt+1', src: 'man', man: 'abc', code: '// よそのコード\nreturn input + "!";\n' },
    ]);
    await expect(chip(page, '外から')).toBeVisible();
    await expect(sw(page).locator('.js-empty')).toHaveText('確かめていないコードです。▶ で中身を見てから実行します');
    // Alt+1: not a target (nothing runs, the key is left to the browser).
    await page.keyboard.press('Alt+1');
    await page.waitForTimeout(300);
    await expect(st(page)).toHaveText('');
    expect(await frames(page)).toBe(0);
    // ▶: the code is shown first; キャンセル runs nothing.
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    await expect(dlg(page)).toBeVisible();
    await expect(dlg(page).locator('h2')).toHaveText('「外から」を実行しますか');
    await expect(dlg(page).locator('.dlg-code')).toHaveText('// よそのコード\nreturn input + "!";\n');
    await expect(dlg(page).locator('.dlg-note')).toHaveText('2 行・30 文字・入力: 手で入れた文字');
    await dlg(page).getByRole('button', { name: 'キャンセル' }).click();
    await expect(dlg(page)).toHaveCount(0);
    await expect(st(page)).toHaveText('');
    // Edited here, it is still not confirmed (利用者の決定: 確認を押すまでは確かめていない).
    await front(page);
    await sw(page).locator('textarea.jsta').fill('return input + "?";');
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    await expect(dlg(page).locator('.dlg-code')).toHaveText('return input + "?";');
    await dlg(page).getByRole('button', { name: '実行する' }).click();
    await expect(sw(page).locator('.jlg.res .x')).toHaveText('abc?');
    // Confirmed: runs at once from now on, also after a reload, and Alt+1 runs it.
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    await expect(st(page)).toHaveText(/^完了 /);
    await expect(dlg(page)).toHaveCount(0);
    await page.evaluate(async () => { await (window as unknown as { __lgdDash?: DashHook }).__lgdDash?.records?.settled(); });
    await page.reload();
    await expect(chip(page, '外から')).toBeVisible();
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    await expect(sw(page).locator('.jlg.res .x')).toHaveText('abc?');
    await expect(dlg(page)).toHaveCount(0);
    await page.keyboard.press('Alt+1');
    await expect(page.locator('.toast').filter({ hasText: '外から：' })).toBeVisible();
    // What was confirmed stays on this device: the export does not carry it.
    const ex = await page.evaluate(async () => (await (window as unknown as { __lgdDash?: DashHook }).__lgdDash?.exportAll())?.text ?? '');
    expect(ex).not.toContain('lgd.rt:scr');
    expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('lgd.rt:scr') ?? '{}') as object).length)).toBeGreaterThan(0);
  });

  test('確かめる画面では、長い空白や空行の向こう・見えない改行のあと・枠の下にコードを隠せない', async ({ page }) => {
    await open(page);
    await importScripts(page, [
      { id: 'x1', n: '外から', key: null, src: 'clip', man: '', code: 'return 1;' + ' '.repeat(400) + 'console.log("hidden");\n' + '\n'.repeat(60) + 'console.log(input);\n' + 'x();\n'.repeat(40) + 'a(); // c\u2028b(); // d\rc();' },
    ]);
    await expect(chip(page, '外から')).toBeVisible();
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    const code = dlg(page).locator('.dlg-code');
    await expect(code).toContainText('return 1;⟦空白×400⟧console.log("hidden");\n⟦空行×60⟧\nconsole.log(input);');
    // Line ends a `//` comment stops at, though the box would not show them as one (CR, U+2028), break the line here too.
    await expect(code).toContainText('a(); // c⟦U+2028⟧\nb(); // d⟦CR⟧\nc();');
    // Nothing to the right (it wraps); what goes on below is said in words.
    expect(await code.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    await expect(dlg(page).locator('.dlg-note')).toHaveText(/^105 行・\d+ 文字・入力: クリップボード（「実行する」のあとに読みます）。枠の下にも続きがあります（スクロールで見られます）$/);
    await dlg(page).getByRole('button', { name: 'キャンセル' }).click();
    await expect(st(page)).toHaveText('');
  });

  test('利用者のコードは実行環境の口を使えない（偽の知らせで Worker を増やせない）', async ({ page }) => {
    const workers: string[] = [];
    page.on('worker', (w) => { workers.push(w.url()); });
    await open(page);
    await front(page);
    await sw(page).locator('textarea.jsta').fill([
      'const pr = Object.getPrototypeOf(self);',
      'const out = [typeof postMessage, typeof self.postMessage, typeof (pr && pr.postMessage), typeof send, typeof emit, typeof end];',
      'for (let i = 0; i < 40; i++) { try { pr.postMessage({ k: "syn", x: "x", ln: 0 }); } catch (e) { /* none */ } }',
      'await sleep(300);',
      'return out.join(" ");',
    ].join('\n'));
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    await expect(st(page)).toHaveText(/^完了 /);
    await expect(sw(page).locator('.jlg.res .x')).toHaveText('undefined undefined undefined undefined undefined undefined');
    // The prelude's worker only (some browsers do not report workers of a sandboxed frame at all).
    expect(workers.length).toBeLessThanOrEqual(1);
  });

  test('この端末で書いたコード（＋ の新しいスクリプトとその書き換え）は確かめずに実行できる', async ({ page }) => {
    await open(page);
    await sw(page).getByRole('button', { name: 'スクリプトを追加' }).click();
    // The name row opens with a new script; closed again (at 3×3 the output would cover the strip).
    await sw(page).getByRole('button', { name: '名前とショートカット' }).click();
    await front(page);
    await sw(page).locator('textarea.jsta').fill('return 6 * 7;');
    await sw(page).getByRole('button', { name: '実行', exact: true }).click();
    await expect(sw(page).locator('.jlg.res .x')).toHaveText('42');
    await expect(dlg(page)).toHaveCount(0);
  });
});
