import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { REGISTRY } from '../src/app/registry/registry';
import { RoomCore, roomOf, tagOk, type Sock } from '../relay/src/share';
import { memStore } from '../src/widgets/share/net/test-relay';

/**
 * P4g 受け渡し（docs/lgd/p4.md）: 2つの端末（ブラウザのコンテキストを2つ）が、6桁のコードと確認の絵文字でペアリングし、
 * 送り合う。相手が閉じている間は中継が預かり、開いたら届く。解除は相手にも伝わる。鍵・部屋・中継の URL は書き出しに入らない。
 *
 * 中継は、本物の中継（Cloudflare の Durable Object）と同じ部屋の決まり `RoomCore`（relay/src/share.ts）をこのテストの中で
 * 動かし、Playwright の WebSocket の差し替え（`routeWebSocket`）でつなぐ。外の中継へは出ない。WebRTC はブラウザの中で
 * つながれば直接、つながらなければ中継で運ぶ（どちらでも届くことを確かめる）。
 */
test.use({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
const RELAY = 'https://relay.test';

type Room = { core: RoomCore; socks: Sock[] };
/** The relay's rooms for one test (shared by both devices). */
function relay(): { connect: (ctx: BrowserContext) => Promise<void>; rooms: Map<string, Room & { store: ReturnType<typeof memStore> }> } {
  const rooms = new Map<string, Room & { store: ReturnType<typeof memStore> }>();
  return {
    rooms,
    connect: async (ctx) => {
      await ctx.route(RELAY + '/share/ice', r => r.fulfill({ json: { iceServers: [] }, headers: { 'access-control-allow-origin': '*' } }));
      await ctx.routeWebSocket(/^wss:\/\/relay\.test\//, (ws) => {
        const u = new URL(ws.url());
        const room = roomOf(u.pathname);
        const tag = u.searchParams.get('d');
        if (!room || !tagOk(tag)) { void ws.close({ code: 1008, reason: 'bad' }); return; }
        const key = room.kind + ':' + room.name;
        let r = rooms.get(key);
        if (!r) {
          const socks: Sock[] = [];
          const store = memStore();
          r = { core: new RoomCore(room.kind, store, () => socks, Date.now), socks, store };
          rooms.set(key, r);
        }
        const rr = r;
        const sock: Sock = { tag: tag ?? '', send: (s) => { ws.send(s); }, close: (code, reason) => { void ws.close({ code, reason }); } };
        rr.socks.push(sock);
        void rr.core.join(sock);
        ws.onMessage((m) => { void rr.core.message(sock, String(m)); });
        ws.onClose(() => {
          const i = rr.socks.indexOf(sock);
          if (i >= 0) { rr.socks.splice(i, 1); rr.core.leave(sock); }
        });
      });
    },
  };
}

const board = JSON.stringify({
  v: 1, tourDone: true, groups: [{ id: 'g0', n: 'ボード 1' }], order: Object.keys(REGISTRY),
  off: Object.fromEntries(Object.keys(REGISTRY).filter(k => k !== 'share').map(k => [k, true])),
  place: { share: 'g0' },
});
async function device(browser: Browser, r: ReturnType<typeof relay>, conf: Record<string, unknown> | null): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP', viewport: { width: 1280, height: 860 } });
  await r.connect(ctx);
  await ctx.addInitScript(([g, c]) => {
    if (localStorage.getItem('lgd.v1:global')) return;
    localStorage.setItem('lgd.v1:global', g);
    if (c) localStorage.setItem('lgd.rt:share', c);
  }, [board, conf ? JSON.stringify(conf) : ''] as const);
  const page = await ctx.newPage();
  await page.goto('/');
  await expect(share(page)).toBeVisible();
  return { ctx, page };
}
const share = (page: Page) => page.locator('.w[data-wid="share"]');
const sheet = (page: Page) => page.locator('.sheet.open[aria-label="端末をつなぐ"]');
async function openDevices(page: Page): Promise<void> {
  await share(page).locator('.ab .abb').nth(1).click();
  await expect(sheet(page)).toBeVisible();
}
async function send(page: Page, text: string): Promise<void> {
  await share(page).getByRole('textbox', { name: '送る文やURL' }).fill(text);
  await share(page).getByRole('button', { name: '送る', exact: true }).click();
}
const row = (page: Page, text: string) => share(page).locator('.srow').filter({ hasText: text });

/** A shows a code (after entering the relay), B enters it; both press 同じ when the emoji match. */
async function pairUp(a: Page, b: Page): Promise<void> {
  await openDevices(a);
  await expect(sheet(a).locator('.dev-qr-empty')).toHaveText('中継サーバーのURLを入れると、コードを出せます');
  await sheet(a).getByRole('textbox', { name: 'この端末の名前' }).fill('MacBook');
  await sheet(a).getByRole('textbox', { name: 'この端末の名前' }).press('Enter');
  const relayIn = sheet(a).getByRole('textbox', { name: '中継サーバーのURL' });
  await relayIn.fill('http://relay.test');
  await relayIn.press('Enter');
  await expect(sheet(a).getByRole('alert')).toContainText('使えないURLです');
  await relayIn.fill(RELAY);
  await relayIn.press('Enter');
  await expect(sheet(a).getByRole('img', { name: 'ペアリング用のQRコード' })).toBeVisible();
  const label = await sheet(a).locator('.pcode').getAttribute('aria-label');
  const code = /(\d{6})$/.exec(label ?? '')?.[1] ?? '';
  expect(code).toMatch(/^\d{6}$/);
  await expect(sheet(a)).toContainText('残り 4:5');

  await openDevices(b);
  await sheet(b).getByRole('button', { name: 'コードを入力' }).click();
  await sheet(b).getByRole('textbox', { name: '6桁のコード' }).fill(code);
  const sasA = sheet(a).getByRole('img', { name: /^確認の絵文字 / });
  const sasB = sheet(b).getByRole('img', { name: /^確認の絵文字 / });
  await expect(sasA).toBeVisible();
  await expect(sasB).toBeVisible();
  expect(await sasA.getAttribute('aria-label')).toBe(await sasB.getAttribute('aria-label'));
  await expect(sheet(a)).toContainText('「iPhone」にも同じ絵文字');
  await expect(sheet(b)).toContainText('「MacBook」にも同じ絵文字');
  await sheet(a).getByRole('button', { name: '同じ' }).click();
  await expect(sheet(a).getByRole('button', { name: '相手を待っています…' })).toBeDisabled();
  await sheet(b).getByRole('button', { name: '同じ' }).click();
  await expect(a.locator('.toast').filter({ hasText: '「iPhone」とつながりました' })).toBeVisible();
  await expect(b.locator('.toast').filter({ hasText: '「MacBook」とつながりました' })).toBeVisible();
  await expect(sheet(a).locator('.dev-list .drow')).toContainText('iPhone');
  await expect(sheet(a).locator('.dev-list .drow')).toContainText('接続中', { timeout: 10_000 });
  await expect(sheet(b).locator('.dev-list .drow')).toContainText('MacBook');
  await sheet(a).getByRole('button', { name: '閉じる' }).click();
  await sheet(b).getByRole('button', { name: '閉じる' }).click();
}

test('2台がコードと確認の絵文字でつながり、送り合える。閉じている間は預かり、開いたら届く', async ({ browser }) => {
  test.setTimeout(90_000);
  const r = relay();
  const A = await device(browser, r, null);
  const B = await device(browser, r, { name: 'iPhone', relay: RELAY });
  await expect(share(A.page).locator('.ab')).toContainText('未接続');
  await pairUp(A.page, B.page);
  await expect(share(A.page).locator('.ab')).toContainText('1台とつながっています');
  await expect(share(A.page).locator('.tgts')).toContainText('iPhone');

  // A → B, then B → A (direct when WebRTC connects here, else through the relay).
  await send(A.page, '駅に着きました');
  await expect(row(B.page, '駅に着きました')).toContainText(/MacBookから・たった今・(直接|中継)/, { timeout: 15_000 });
  await expect(row(A.page, '駅に着きました')).toContainText(/iPhoneへ・たった今・(直接|中継)/);
  // Which way it went here (WebRTC inside one browser may or may not connect): noted in the report.
  test.info().annotations.push({ type: 'via', description: (await row(B.page, '駅に着きました').textContent()) ?? '' });
  await expect(A.page.locator('.toast').filter({ hasText: 'iPhoneに送りました' })).toBeVisible();
  await send(B.page, 'https://example.com/recipe');
  await expect(row(A.page, 'example.com/recipe')).toContainText(/iPhoneから/, { timeout: 15_000 });

  // B closes (its socket ends first, as a closing page does): the relay keeps the item; B gets it when it opens again.
  await B.page.goto('about:blank');
  await B.page.close();
  await expect(share(A.page).locator('.ab')).toContainText('1台・オフライン', { timeout: 10_000 });
  await send(A.page, 'あとで見てください');
  await expect(row(A.page, 'あとで見てください')).toContainText('保管中', { timeout: 15_000 });
  await expect(A.page.locator('.toast').filter({ hasText: '（相手が開いたら届きます）' })).toBeVisible();
  const held = [...r.rooms.entries()].filter(([k]) => k.startsWith('link:')).flatMap(([, x]) => [...x.store.map.values()]);
  expect(held.length).toBeGreaterThan(0);
  expect(JSON.stringify(held)).not.toContain('あとで見てください');
  const b2 = await B.ctx.newPage();
  await b2.goto('/');
  await expect(row(b2, 'あとで見てください')).toContainText('MacBookから', { timeout: 15_000 });
  await expect(row(b2, 'あとで見てください')).toContainText('中継');

  // The keys, the rooms, the relay and this device's ID are not in the export, nor in the saved data.
  const ids = await A.page.evaluate(() => new Promise<string[]>((res, rej) => {
    const q = indexedDB.open('lgd-share');
    q.onerror = () => { rej(new Error('idb')); };
    q.onsuccess = () => {
      const g = q.result.transaction('peers').objectStore('peers').getAll();
      g.onsuccess = () => { res((g.result as { id: string; room: string; key: CryptoKey }[]).flatMap(p => [p.id, p.room, String(p.key.extractable)])); };
    };
  }));
  expect(ids[2]).toBe('false');
  const conf = JSON.parse(await A.page.evaluate(() => localStorage.getItem('lgd.rt:share') ?? '{}')) as { id: string; relay: string };
  expect(conf.relay).toBe(RELAY);
  const json = await A.page.evaluate(() => (window as Window & { __lgdDash?: { exportJson(): string } }).__lgdDash?.exportJson() ?? '');
  expect(json).toContain('"format":"lgd-dashboard"');
  for (const s of [ids[0] ?? 'x', ids[1] ?? 'x', conf.id, RELAY]) expect(json).not.toContain(s);
  const saved = await A.page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('lgd.v1:')).map(k => localStorage.getItem(k) ?? '').join('\n'));
  for (const s of [ids[0] ?? 'x', ids[1] ?? 'x', RELAY]) expect(saved).not.toContain(s);

  // Unpair from A: B is told, and both lists are empty.
  await openDevices(A.page);
  await sheet(A.page).getByRole('button', { name: '解除' }).click();
  await A.page.locator('.dlg.open').getByRole('button', { name: '解除する' }).click();
  await Promise.all([
    expect(A.page.locator('.toast').filter({ hasText: '「iPhone」との接続を解除しました' })).toBeVisible({ timeout: 15_000 }),
    expect(b2.locator('.toast').filter({ hasText: '「MacBook」との接続が相手の端末で解除されました' })).toBeVisible({ timeout: 15_000 }),
  ]);
  await expect(sheet(A.page)).toContainText('まだありません');
  await expect(share(b2).locator('.ab')).toContainText('未接続');
  await A.ctx.close();
  await B.ctx.close();
});

test('絵文字が違えば「違う」でやめ、どちらにも保存しない', async ({ browser }) => {
  const r = relay();
  const A = await device(browser, r, { name: 'MacBook', relay: RELAY });
  const B = await device(browser, r, { name: 'iPhone', relay: RELAY });
  await openDevices(A.page);
  await expect(sheet(A.page).getByRole('img', { name: 'ペアリング用のQRコード' })).toBeVisible();
  const code = /(\d{6})$/.exec(await sheet(A.page).locator('.pcode').getAttribute('aria-label') ?? '')?.[1] ?? '';
  await openDevices(B.page);
  await sheet(B.page).getByRole('button', { name: 'コードを入力' }).click();
  await sheet(B.page).getByRole('textbox', { name: '6桁のコード' }).fill(code);
  await expect(sheet(B.page).getByRole('img', { name: /^確認の絵文字 / })).toBeVisible();
  await sheet(B.page).getByRole('button', { name: '違う' }).click();
  await expect(sheet(B.page)).toContainText('絵文字が違ったので、つなぎませんでした');
  await expect(sheet(A.page)).toContainText('新しいコードを出す');
  await expect(sheet(A.page)).toContainText('まだありません');
  await expect(sheet(B.page)).toContainText('まだありません');
  // A wrong code: no one there.
  await sheet(B.page).getByRole('textbox', { name: '6桁のコード' }).fill('000000');
  await expect(sheet(B.page)).toContainText('このコードの端末が見つかりません', { timeout: 15_000 });
  await A.ctx.close();
  await B.ctx.close();
});

test('ペアリングの QR の URL で開くと、コードの入力から始まり、始める前に聞く。リンクの中継はつながったときだけ保存する（アドレスから # を消す）', async ({ browser }) => {
  const r = relay();
  const A = await device(browser, r, { name: 'MacBook', relay: RELAY });
  await openDevices(A.page);
  await expect(sheet(A.page).getByRole('img', { name: 'ペアリング用のQRコード' })).toBeVisible();
  const code = /(\d{6})$/.exec(await sheet(A.page).locator('.pcode').getAttribute('aria-label') ?? '')?.[1] ?? '';
  const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
  await r.connect(ctx);
  await ctx.addInitScript(([g]) => { if (!localStorage.getItem('lgd.v1:global')) localStorage.setItem('lgd.v1:global', g); }, [board] as const);
  const b = await ctx.newPage();
  await b.goto('/#pair=' + code + '&relay=' + encodeURIComponent(RELAY));
  await expect(sheet(b)).toBeVisible();
  expect(new URL(b.url()).hash).toBe('');
  // A link can come from someone else: asked first, and the relay is not kept yet (review 2026-12-22).
  const dlg = b.locator('dialog.dlg.open');
  await expect(dlg).toContainText('中継サーバー「relay.test」を使ってペアリングしますか？');
  await expect(sheet(b).getByRole('textbox', { name: '中継サーバーのURL' })).toHaveValue('');
  expect(await b.evaluate(() => localStorage.getItem('lgd.rt:share') ?? '')).not.toContain('relay.test');
  await dlg.getByRole('button', { name: 'ペアリングする' }).click();
  await expect(sheet(b).getByRole('img', { name: /^確認の絵文字 / })).toBeVisible();
  await expect(sheet(b)).toContainText('相手の端末が手元に無いときは「違う」を押してください');
  await sheet(A.page).getByRole('button', { name: '同じ' }).click();
  await sheet(b).getByRole('button', { name: '同じ' }).click();
  await expect(sheet(b).locator('.dev-list')).toContainText('MacBook');
  await expect(sheet(b).getByRole('textbox', { name: '中継サーバーのURL' })).toHaveValue(RELAY);
  await A.ctx.close();
  await ctx.close();
});
