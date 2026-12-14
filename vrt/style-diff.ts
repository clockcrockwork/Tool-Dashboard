// 見た目を変えないはずの書き換え（直書きの style をクラスへ移す、など）を、要素ごとの計算済みスタイルで確かめる。
//   node vrt/style-diff.ts --base <URL> --head <URL> [-s シナリオ] [-v desktop] [-t light] [--gallery] [--seen <file>]
//   node vrt/style-diff.ts --sb-base <URL> --sb-head <URL> [--seen <file>]   （Storybook の全ストーリーと、ウィジェットの大きさ違い）
//   --only <文字列> で、名前にその文字列を含むものだけ比べる
// 再現度テストのシナリオ（と、--gallery で部品シート、--sb-* で Storybook）を、書き換える前（base）と後（head）の両方で同じ手順で開き、
// 全要素の getComputedStyle を比べる。DOM の形が違うとき・値が1つでも違うときは終了コード 1。
// 画像の比較（npm run vrt）より厳しく、見えない差（隠れている要素・はみ出した部分）も拾う。
// --seen に渡したファイルへ、base で描かれた要素の style 属性の値（直書き）を書き出す。どの直書きが比べられたかの確認に使う。
import { writeFile } from 'node:fs/promises';
import type { Browser, Page } from '@playwright/test';
import { parseCli, planShots, type PlannedShot } from './lib/cli.ts';
import { launchBrowser, newPage, runSteps, waitFonts, VIEWPORTS } from './lib/env.ts';
import { appStorage } from './lib/targets.ts';
import type { ThemeName, ViewportName } from './lib/types.ts';

interface Snap {
  paths: string[];
  styles: string[];
  inline: string[];
  props: string[];
}

/** ページの全要素について、パス・計算済みスタイル（全プロパティ）・style 属性を取る */
async function snap(page: Page): Promise<Snap> {
  return page.evaluate(() => {
    for (const a of document.getAnimations()) {
      try {
        a.finish();
      } catch {
        /* 終わりのない動き（infinite）は止めて最初に戻す */
        a.cancel();
      }
    }
    const els = [...document.querySelectorAll('body *')];
    const first = getComputedStyle(document.body);
    const props: string[] = [];
    for (let i = 0; i < first.length; i++) props.push(first[i]!);
    const pathOf = (el: Element): string => {
      const parts: string[] = [];
      for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
        const i = e.parentElement ? [...e.parentElement.children].indexOf(e) : 0;
        parts.push(`${e.tagName.toLowerCase()}${e.classList.length ? '.' + [...e.classList].join('.') : ''}:${i}`);
      }
      return parts.reverse().join('>');
    };
    return {
      paths: els.map(pathOf),
      styles: els.map((el) => {
        const cs = getComputedStyle(el);
        return props.map((p) => cs.getPropertyValue(p)).join('\u0001');
      }),
      inline: els.map((el) => el.getAttribute('style') ?? ''),
      props,
    };
  });
}

/** クラス名だけ違うのは書き換えのうちなので、パスの比較ではクラスを外す */
const bare = (p: string): string => p.replace(/\.[^:>]+:/g, ':');

async function open(browser: Browser, url: string, shot: { steps: PlannedShot['scenario']['steps']; ready?: PlannedShot['scenario']['ready']; seed?: PlannedShot['scenario']['seed'] }, viewport: ViewportName, theme: ThemeName, appReady: string): Promise<{ s: Snap; close: () => Promise<void> }> {
  const { context, page } = await newPage(browser, { viewport, theme, storage: appStorage(shot.seed) });
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.locator(appReady).first().waitFor({ state: 'visible', timeout: 20000 });
  await waitFonts(page);
  await page.waitForTimeout(600);
  const steps = typeof shot.steps === 'function' ? shot.steps(viewport) : (shot.steps ?? []);
  await runSteps(page, steps, viewport);
  const ready = typeof shot.ready === 'function' ? shot.ready(viewport) : shot.ready;
  if (ready) await page.locator(ready).first().waitFor({ state: 'visible', timeout: 8000 });
  if (!VIEWPORTS[viewport].hasTouch) await page.mouse.move(0, VIEWPORTS[viewport].height - 1);
  // 模擬の読み込み中（天気の段は約 1 秒の骨組みのあとに出る）が終わるのを待つ。読み込み中の見本はそのまま（5 秒で諦める）
  await page.waitForFunction(() => !document.querySelector('.skl'), null, { timeout: 5000 }).catch(() => {});
  await waitFonts(page);
  await page.waitForTimeout(400);
  return { s: await snap(page), close: () => context.close() };
}

function compare(a: Snap, b: Snap): string[] {
  const out: string[] = [];
  if (a.props.join() !== b.props.join()) return ['プロパティの並びが違います（ブラウザが違う？）'];
  if (a.paths.length !== b.paths.length || a.paths.some((p, i) => bare(p) !== bare(b.paths[i]!))) {
    const i = a.paths.findIndex((p, j) => bare(p) !== bare(b.paths[j] ?? ''));
    return [`DOM の形が違います（要素 ${a.paths.length} / ${b.paths.length}、最初の違い ${a.paths[i] ?? '-'} ⇔ ${b.paths[i] ?? '-'}）`];
  }
  for (let i = 0; i < a.styles.length; i++) {
    if (a.styles[i] === b.styles[i]) continue;
    const av = a.styles[i]!.split('\u0001');
    const bv = b.styles[i]!.split('\u0001');
    const diffs = a.props.flatMap((p, j) => (av[j] === bv[j] ? [] : [`${p}: ${av[j]} → ${bv[j]}`]));
    out.push(`${b.paths[i]}${a.inline[i] ? `  [style="${a.inline[i]}"]` : ''}\n      ${diffs.slice(0, 8).join('\n      ')}${diffs.length > 8 ? `\n      …ほか ${diffs.length - 8}` : ''}`);
  }
  return out;
}

async function main(): Promise<number> {
  const { filters, values } = parseCli({ base: { type: 'string' }, head: { type: 'string' }, gallery: { type: 'boolean' }, seen: { type: 'string' }, jobs: { type: 'string' }, 'sb-base': { type: 'string' }, 'sb-head': { type: 'string' }, only: { type: 'string' } });
  type Item = { id: string; url: string; base: string; head: string; viewport: ViewportName; theme: ThemeName; ready: string; shot: Parameters<typeof open>[2] };
  const items: Item[] = [];
  const base = values.base as string | undefined;
  const head = values.head as string | undefined;
  const sbBase = values['sb-base'] as string | undefined;
  const sbHead = values['sb-head'] as string | undefined;
  if (!(base && head) && !(sbBase && sbHead)) throw new Error('--base と --head（または --sb-base と --sb-head）の URL が要ります');
  if (base && head) {
    const onlyGallery = values.gallery && !filters.scenarios.length;
    if (!onlyGallery) {
      for (const s of planShots(filters)) items.push({ id: s.id, url: '', base, head, viewport: s.viewport, theme: s.theme, ready: '.nav .nbar', shot: s.scenario });
    }
    if (values.gallery) {
      for (const vp of filters.viewports.length ? filters.viewports : (['desktop', 'mobile'] as const)) {
        items.push({ id: `gallery-${vp}`, url: 'gallery.html', base, head, viewport: vp, theme: 'light', ready: '.toc', shot: { steps: [] } });
      }
    }
  }
  if (sbBase && sbHead) {
    // 全ストーリーと、ウィジェットごとに最初のストーリーを横 1〜4 × 縦 1〜3 で（大きさで出し分ける部分を通すため）
    const index = (await (await fetch(new URL('index.json', sbBase))).json()) as { entries: Record<string, { type: string; title: string }> };
    const stories = Object.entries(index.entries).filter(([, e]) => e.type === 'story');
    const firstOf = new Map<string, string>();
    for (const [id, e] of stories) if (e.title.startsWith('Widgets/') && !firstOf.has(e.title)) firstOf.set(e.title, id);
    const add = (id: string, args = ''): void => {
      const url = `iframe.html?id=${id}&viewMode=story${args ? `&args=${args}` : ''}`;
      items.push({ id: `sb:${id}${args ? ` ${args}` : ''}`, url, base: sbBase, head: sbHead, viewport: 'desktop', theme: 'light', ready: '#storybook-root > *', shot: { steps: [] } });
    };
    for (const [id] of stories) add(id);
    for (const id of firstOf.values()) for (let w = 1; w <= 4; w++) for (let h = 1; h <= 3; h++) add(id, `w:${w};h:${h}`);
  }
  // --only <文字列>: 名前にその文字列を含むものだけ（揺れの確かめ直しなど）
  const only = values.only as string | undefined;
  if (only) items.splice(0, items.length, ...items.filter((it) => it.id.includes(only)));
  const browser = await launchBrowser();
  const seen = new Set<string>();
  let bad = 0;
  let next = 0;
  const jobs = Number(values.jobs ?? 3) || 3;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const it = items[next++]!;
      let a: Awaited<ReturnType<typeof open>> | null = null;
      let b: Awaited<ReturnType<typeof open>> | null = null;
      try {
        a = await open(browser, new URL(it.url, it.base).href, it.shot, it.viewport, it.theme, it.ready);
        b = await open(browser, new URL(it.url, it.head).href, it.shot, it.viewport, it.theme, it.ready);
        for (const v of a.s.inline) if (v) seen.add(v);
        const d = compare(a.s, b.s);
        if (d.length) {
          bad++;
          console.log(`✗ ${it.id}（${d.length} 要素）\n  ${d.slice(0, 12).join('\n  ')}${d.length > 12 ? `\n  …ほか ${d.length - 12} 要素` : ''}`);
        } else console.log(`✓ ${it.id}（${a.s.paths.length} 要素）`);
      } catch (e) {
        bad++;
        console.log(`! ${it.id}: ${(e as Error).message.split('\n')[0]}`);
      } finally {
        await a?.close();
        await b?.close();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, items.length) }, worker));
  await browser.close();
  if (values.seen) await writeFile(values.seen as string, [...seen].sort().join('\n') + '\n');
  console.log(`\n${items.length - bad} / ${items.length} 一致`);
  return bad ? 1 : 0;
}

main().then(
  (c) => process.exit(c),
  (e) => {
    console.error(e);
    process.exit(2);
  },
);
