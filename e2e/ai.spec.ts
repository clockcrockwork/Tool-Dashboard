import { expect, test, type Page } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';

/**
 * P2e ローカルAI（翻訳・AIチャット）の操作（機能・データのゲート）.
 *
 * - この版（P2）には実行部分（エンジン）が無い: 帯は最初から「この版ではローカルAIを使えません」（「準備する」は出ない）。「翻訳」「送信」は
 *   待つ状態を経ずに理由を知らせ、訳文・応答は出ない（見本の訳文・応答を流さない）。何もダウンロードせず、ページの外への通信も起きない。
 * - 実行の寿命（`run: 'request'`）: 明示の操作でだけ動く（置く・開く・前面表示・画面の移動で準備も生成もしない）。止めたあとに届いた文は
 *   捨てる（実行 ID）。生成は同時に1つだけ。ここだけは開発用のサーバーのモジュールからテスト用のエンジンに差し替えて確かめる
 *   （`/src/widgets/localai/engine.ts` の `setAiEngine`。何もダウンロード・生成せず、テストが文を渡す）。
 * - 保存: 翻訳は言語の組だけ（入力と訳文は保存しない）。会話は IndexedDB（「会話を保存」がオフなら空）、生成途中の応答は保存しない。
 * - 人前では隠すの既定はオン（翻訳・AIチャット）。
 */
const KINDS = ['translate', 'chat'];

type Seed = { veil?: boolean; memo?: boolean };
type DashHook = {
  exportJson: () => string;
  records: { settled: () => Promise<void>; get: (k: string) => Promise<unknown> } | null;
  layout: { value: { pos: Record<string, { page: number }> } };
  go: (p: number, s: boolean) => void;
};
type Win = Window & { __lgdDash?: DashHook; __ai?: TestAi };
/** The test engine (in the page): records what the widgets asked; the test resolves them. */
type TestAi = {
  preps: number;
  gens: { req: Record<string, unknown>; on: (t: string) => void; end: (o: unknown) => void; stopped: boolean }[];
  ready: () => void;
};

async function open(page: Page, widgets: Record<string, Record<string, unknown>> = {}, seed: Seed = {}): Promise<void> {
  await page.clock.install({ time: new Date('2026-11-19T10:24:36+09:00') });
  const placed = [...KINDS, ...(seed.memo ? ['memo'] : [])];
  const items: Record<string, string> = {
    'lgd.v1:global': JSON.stringify({
      v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: Object.keys(REGISTRY),
      off: Object.fromEntries(Object.keys(REGISTRY).filter(k => !placed.includes(k)).map(k => [k, true])),
      place: Object.fromEntries(placed.map(k => [k, 'g0'])),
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
const band = (page: Page, kind: string) => w(page, kind).locator('.ais');
const localText = (page: Page): Promise<string> => page.evaluate(() => Object.keys(localStorage).map(k => k + '=' + (localStorage.getItem(k) ?? '')).join('\n'));
const exported = (page: Page): Promise<string> => page.evaluate(() => (window as Win).__lgdDash?.exportJson() ?? '');
const stored = (page: Page, key: string): Promise<unknown> => page.evaluate(async (k) => {
  const r = (window as Win).__lgdDash?.records;
  await r?.settled();
  return r?.get(k);
}, key);
async function toWidget(page: Page, kind: string): Promise<void> {
  await page.evaluate((k) => {
    const d = (window as Win).__lgdDash;
    const p = d?.layout.value.pos[k];
    if (d && p) d.go(p.page, false);
  }, kind);
  await expect(w(page, kind)).toBeInViewport();
}

/** Replaces the engine in the page by a test engine (the dev server shares the module with the app). Nothing is downloaded. */
async function testEngine(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const m = await import('/src/widgets/localai/engine.ts' as string) as { setAiEngine: (e: unknown) => void };
    let readyFn: () => void = () => {};
    const ai: TestAi = { preps: 0, gens: [], ready: () => { readyFn(); } };
    (window as Win).__ai = ai;
    m.setAiEngine({
      name: 'e2e',
      available: true,
      stored: () => Promise.resolve(false),
      prepare: () => {
        ai.preps++;
        return { done: new Promise((ok) => { readyFn = () => { ok({ k: 'ready' }); }; }), stop: () => {} };
      },
      generate: (req: Record<string, unknown>, on: (t: string) => void) => {
        let end: (o: unknown) => void = () => {};
        const g = { req, on, end: (o: unknown) => { end(o); }, stopped: false };
        ai.gens.push(g);
        return { done: new Promise((ok) => { end = ok; }), stop: () => { g.stopped = true; } };
      },
      unload: () => {},
      remove: () => Promise.resolve(false),
    });
  });
}
const aiCount = (page: Page): Promise<{ preps: number; gens: number }> => page.evaluate(() => ({ preps: (window as Win).__ai?.preps ?? -1, gens: (window as Win).__ai?.gens.length ?? -1 }));
const stream = (page: Page, i: number, text: string): Promise<void> => page.evaluate(([n, t]) => { (window as Win).__ai?.gens[n as number]?.on(t as string); }, [i, text] as const);
const finish = (page: Page, i: number, text: string): Promise<void> => page.evaluate(([n, t]) => { (window as Win).__ai?.gens[n as number]?.end({ k: 'done', x: t }); }, [i, text] as const);

test.describe('P2: この版には実行部分が無い（何もダウンロード・生成しない）', () => {
  test('帯は最初から「この版ではローカルAIを使えません」（準備するは出ない）。翻訳・送信は理由を知らせるだけで、訳文も応答も出ない。外への通信は無い', async ({ page }) => {
    const outside: string[] = [];
    page.on('request', (r) => { const u = new URL(r.url()); if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') outside.push(r.url()); });
    await open(page);
    await toWidget(page, 'translate');
    const t = w(page, 'translate');
    await expect(band(page, 'translate')).toHaveClass(/\bshow\b/);
    await expect(band(page, 'translate').locator('.tx')).toHaveText('この版ではローカルAIを使えません');
    await expect(band(page, 'translate').locator('button')).toHaveCount(0);
    await t.getByRole('button', { name: '翻訳', exact: true }).click();
    await expect(toast(page, 'この版にはローカルAIの実行部分が入っていないため使えません（モデルはダウンロードしていません）')).toBeVisible();
    await expect(band(page, 'translate').locator('.tx')).toHaveText('この版ではローカルAIを使えません');
    await expect(band(page, 'translate').locator('.aip, .sp')).toHaveCount(0);
    await expect(t.locator('.trout')).toHaveText('ここに訳文が出ます');
    await expect(t.getByRole('button', { name: '翻訳', exact: true })).toBeVisible();
    // The state is shared: the chat says the same.
    await toWidget(page, 'chat');
    await expect(band(page, 'chat').locator('.tx')).toHaveText('この版ではローカルAIを使えません');
    const c = w(page, 'chat');
    await c.getByRole('textbox', { name: 'AIへのメッセージ' }).fill('こんにちは');
    await page.keyboard.press('Enter');
    await expect(c.locator('.mu')).toHaveText(['こんにちは']);
    await expect(c.locator('.ma')).toHaveCount(0);
    // (On a phone touching the field opened it in front: Esc closes it.)
    await page.keyboard.press('Escape');
    // The global settings: 「この版では使えません」, prepare disabled, model and way of running still chosen and saved.
    await page.locator('.nav button[aria-label="全体の設定"]').click();
    const sh = page.locator('.sheet.open[aria-label="全体の設定"]');
    await sh.locator('button.dsc', { hasText: 'ローカルAI' }).click();
    await expect(sh.getByText(/^この版では使えません・標準・/)).toBeVisible();
    await expect(sh.getByRole('button', { name: '準備する（約1.0GB）' })).toBeDisabled();
    await expect(sh.getByRole('button', { name: 'モデルを削除' })).toBeDisabled();
    await sh.locator('[aria-label="モデル"] button', { hasText: '軽量' }).click();
    await expect(sh.getByText(/^この版では使えません・軽量・/)).toBeVisible();
    await expect.poll(() => localText(page)).toContain('"aiModel":"軽量"');
    expect(outside).toEqual([]);
  });
});

test.describe('翻訳', () => {
  test('言語の組は保存し、入力と訳文は保存しない（再読み込みでプロトタイプの文に戻る）', async ({ page }) => {
    await open(page);
    await toWidget(page, 'translate');
    const t = w(page, 'translate');
    await t.getByLabel('翻訳先の言語').selectOption('韓国語');
    await t.getByLabel('翻訳元の言語').selectOption('日本語');
    await t.getByRole('textbox', { name: '翻訳する文章' }).fill('秘密の文章です');
    await expect.poll(() => localText(page)).toContain('韓国語');
    expect(await localText(page)).not.toContain('秘密の文章');
    expect(await exported(page)).not.toContain('秘密の文章');
    await page.reload();
    await toWidget(page, 'translate');
    await expect(t.getByLabel('翻訳先の言語')).toHaveValue('韓国語');
    await expect(t.getByLabel('翻訳元の言語')).toHaveValue('日本語');
    await expect(t.getByRole('textbox', { name: '翻訳する文章' })).toHaveValue('明日の会議は15時からに変更になりました。資料は午前中に共有します。');
    // 入れ替え: the pair and the texts.
    await t.getByRole('button', { name: '言語を入れ替える' }).click();
    await expect(t.getByLabel('翻訳元の言語')).toHaveValue('韓国語');
    await expect(t.getByLabel('翻訳先の言語')).toHaveValue('日本語');
  });

  test('実行は明示の操作だけ: 流れる訳文、止めると残り、あとから届いた文は捨てる。生成中はチャットの送信を押せない', async ({ page }) => {
    await open(page, {}, { memo: true });
    await testEngine(page);
    // Moving, opening in front and back never prepare or generate.
    await toWidget(page, 'chat');
    await toWidget(page, 'translate');
    const t = w(page, 'translate');
    await t.getByRole('button', { name: '大きく表示' }).click();
    await t.getByRole('button', { name: '元の大きさに戻す' }).click();
    expect(await aiCount(page)).toEqual({ preps: 0, gens: 0 });
    // Ctrl+Enter while not prepared: remembered, prepared, then translated.
    await t.getByRole('textbox', { name: '翻訳する文章' }).click();
    await page.keyboard.press('Control+Enter');
    await expect.poll(() => aiCount(page)).toEqual({ preps: 1, gens: 0 });
    await page.evaluate(() => { (window as Win).__ai?.ready(); });
    await expect.poll(() => aiCount(page)).toEqual({ preps: 1, gens: 1 });
    await expect(band(page, 'translate')).not.toHaveClass(/\bshow\b/);
    await stream(page, 0, 'Tomorrow\'s meeting');
    await expect(t.locator('.trout .typing')).toHaveText('Tomorrow\'s meeting');
    await expect(t.getByRole('button', { name: '止める' })).toBeVisible();
    // One generation at a time.
    await toWidget(page, 'chat');
    await w(page, 'chat').getByRole('textbox', { name: 'AIへのメッセージ' }).fill('質問');
    await expect(w(page, 'chat').getByRole('button', { name: '送信' })).toBeDisabled();
    await toWidget(page, 'translate');
    await t.getByRole('button', { name: '止める' }).click();
    await stream(page, 0, 'Tomorrow\'s meeting has been moved');
    await finish(page, 0, 'Tomorrow\'s meeting has been moved to 3 p.m.');
    await expect(t.locator('.trout')).toHaveText('Tomorrow\'s meeting');
    await expect(t.getByRole('button', { name: '翻訳', exact: true })).toBeVisible();
    // A new run: its result is taken.
    await t.getByRole('button', { name: '翻訳', exact: true }).click();
    await expect.poll(() => aiCount(page)).toEqual({ preps: 1, gens: 2 });
    await finish(page, 1, 'Hello');
    await expect(t.locator('.trout')).toHaveText('Hello');
    // メモに送る (with 元に戻す).
    await t.getByRole('button', { name: '訳文をメモに送る' }).click();
    await expect(toast(page, 'メモの末尾に追加しました')).toBeVisible();
    await expect(w(page, 'memo').locator('textarea')).toHaveValue(/\n\nHello$/);
    await toast(page, 'メモの末尾に追加しました').getByRole('button', { name: '元に戻す' }).click();
    await expect(w(page, 'memo').locator('textarea')).not.toHaveValue(/Hello/);
    expect(await localText(page)).not.toContain('Hello');
  });
});

test.describe('AIチャット', () => {
  test('Enter で送り、応答は流れてから会話に入る。会話は IndexedDB に保存し、生成途中の応答は保存しない', async ({ page }) => {
    await open(page);
    await testEngine(page);
    await toWidget(page, 'chat');
    const c = w(page, 'chat');
    const box = c.getByRole('textbox', { name: 'AIへのメッセージ' });
    await box.fill('1行目');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('2行目');
    await expect(box).toHaveValue('1行目\n2行目');
    await page.keyboard.press('Enter');
    await expect(c.locator('.mu')).toHaveText(['1行目\n2行目']);
    await expect(c.locator('.ma .mut')).toHaveText('準備ができしだい答えます');
    await page.evaluate(() => { (window as Win).__ai?.ready(); });
    await expect.poll(() => aiCount(page)).toEqual({ preps: 1, gens: 1 });
    await stream(page, 0, '途中の応答');
    await expect(c.locator('.ma.typing')).toHaveText('途中の応答');
    await expect(c.getByRole('button', { name: '生成を止める' })).toBeVisible();
    expect(JSON.stringify(await stored(page, 'chat:chat'))).not.toContain('途中の応答');
    await finish(page, 0, '途中の応答のあとの全文');
    await expect(c.locator('.ma')).toHaveText(['途中の応答のあとの全文']);
    await expect(c.getByRole('button', { name: '応答をコピー' })).toBeVisible();
    expect(await stored(page, 'chat:chat')).toEqual({ v: 1, msgs: [{ id: 1, r: 'u', t: '1行目\n2行目' }, { id: 2, r: 'a', t: '途中の応答のあとの全文' }] });
    expect(await localText(page)).not.toContain('途中の応答');
    expect(await exported(page)).not.toContain('途中の応答');
    await page.reload();
    await toWidget(page, 'chat');
    await expect(c.locator('.mu')).toHaveText(['1行目\n2行目']);
    await expect(c.locator('.ma')).toHaveText(['途中の応答のあとの全文']);
    // 新しい会話 (with 元に戻す).
    await c.getByRole('button', { name: '新しい会話' }).click();
    await expect(c.locator('.sugg .chip')).toHaveCount(3);
    await toast(page, '新しい会話にしました').getByRole('button', { name: '元に戻す' }).click();
    await expect(c.locator('.mu')).toHaveText(['1行目\n2行目']);
  });

  test('「会話を保存」がオフ: 保存した会話を空にし、再読み込みで消える', async ({ page }) => {
    await open(page, { chat: { cfg: { keep: false } } });
    await toWidget(page, 'chat');
    const c = w(page, 'chat');
    await c.getByRole('button', { name: 'この文章を要約して' }).click();
    await expect(c.locator('.mu')).toHaveText(['この文章を要約して']);
    expect(await stored(page, 'chat:chat')).toEqual({ v: 1, msgs: [] });
    await page.reload();
    await toWidget(page, 'chat');
    await expect(c.locator('.mu')).toHaveCount(0);
    await expect(c.locator('.sugg .chip')).toHaveCount(3);
  });

  test('設定シートで「会話を保存」をオフにすると、保存済みの会話（N件）を消す確かめが出る（利用者の決定 U6）', async ({ page }) => {
    await open(page);
    await toWidget(page, 'chat');
    const c = w(page, 'chat');
    await c.getByRole('button', { name: 'この文章を要約して' }).click();
    await expect(c.locator('.mu')).toHaveText(['この文章を要約して']);
    await expect.poll(() => stored(page, 'chat:chat')).toMatchObject({ msgs: [{ t: 'この文章を要約して' }] });
    await page.locator('.nav button[aria-label="ウィジェットを編集"]').click();
    await c.click();
    const sheet = page.locator('.sheet.open[aria-label="ウィジェットの設定"]');
    const keep = sheet.getByRole('switch', { name: '会話を保存' });
    await keep.click();
    const dlg = page.locator('.dlg.open');
    await expect(dlg).toContainText('保存済みの会話（1件）を消します');
    // キャンセル: オンのまま、会話も残る.
    await dlg.getByRole('button', { name: 'キャンセル' }).click();
    await expect(keep).toHaveAttribute('aria-checked', 'true');
    expect(await stored(page, 'chat:chat')).toMatchObject({ msgs: [{ t: 'この文章を要約して' }] });
    // 消してオフにする: 保存は空、この画面の会話は残る.
    await keep.click();
    await dlg.getByRole('button', { name: '消してオフにする' }).click();
    await expect(keep).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => stored(page, 'chat:chat')).toEqual({ v: 1, msgs: [] });
    await expect(c.locator('.mu')).toHaveText(['この文章を要約して']);
  });

  test('定型の依頼は入力欄の先頭に入り、入力欄が伸びる', async ({ page }) => {
    await open(page);
    await toWidget(page, 'chat');
    const c = w(page, 'chat');
    await c.locator('.ab button.abb', { hasText: '要約' }).click();
    await expect(c.getByRole('textbox', { name: 'AIへのメッセージ' })).toHaveValue('次の文章を要約して：\n');
    await c.locator('.ab button.abb', { hasText: '英訳' }).click();
    await expect(c.getByRole('textbox', { name: 'AIへのメッセージ' })).toHaveValue('次の文章を英訳して：\n');
    await expect(c.getByRole('textbox', { name: 'AIへのメッセージ' })).toHaveCSS('height', '64px');
  });
});

test('スマホで入力欄に触れると前面表示（設定の既定オン）', async ({ page, isMobile }) => {
  test.skip(!isMobile, '幅 720px 未満だけの動き');
  await open(page);
  await toWidget(page, 'chat');
  await w(page, 'chat').getByRole('textbox', { name: 'AIへのメッセージ' }).click();
  await expect(w(page, 'chat')).toHaveClass(/\bbig\b/);
  await page.keyboard.press('Escape');
  await expect(w(page, 'chat')).not.toHaveClass(/\bbig\b/);
});

test('人前では隠す: 翻訳と AIチャットは既定で隠れる（中身を描かない）', async ({ page }) => {
  await open(page, {}, { veil: true });
  for (const k of KINDS) {
    await toWidget(page, k);
    await expect(w(page, k)).toHaveClass(/\bveil\b/);
    await expect(w(page, k).locator('.in')).toBeHidden();
    await expect(w(page, k).locator('.veilc button')).toBeVisible();
  }
});
