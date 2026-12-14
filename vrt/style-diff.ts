// 見た目を変えないはずの書き換え（直書きの style をクラスへ移す、など）を、要素ごとの計算済みスタイルで確かめる。
//   node vrt/style-diff.ts --base <URL> --head <URL> [-s シナリオ] [-v desktop] [-t light] [--gallery] [--seen <file>]
//   node vrt/style-diff.ts --sb-base <URL> --sb-head <URL> [--seen <file>]   （Storybook の全ストーリーと、ウィジェットの大きさ違い）
//   --only <文字列> で、名前にその文字列を含むものだけ比べる
//   --pseudo で、::before・::after・::placeholder・::marker も比べる
//   --states hover,focus,focus-visible,active で、操作できる要素（ボタン・リンク・入力など）すべてにその状態を強制して比べる（CDP）
//   --media forced-colors,contrast-more,reduced-motion で、そのメディアを真似て比べる
//   層の勝ち負け（P3f）が効くのはこうした状態なので、CSS の置き場所を変えたときは一度つけて回す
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

/** ページの全要素について、パス・計算済みスタイル（全プロパティ）・style 属性を取る。大きなページ（部品シート＋疑似要素）でも
 *  文字列の上限を超えないよう、要素の一覧をページに置いてから、スタイルを 400 件ずつ受け取る */
async function snap(page: Page, pseudo: boolean): Promise<Snap> {
  type W = Window & { __sd?: { els: (readonly [Element, string])[]; props: string[] } };
  const head = await page.evaluate((pseudo) => {
    for (const a of document.getAnimations()) {
      try {
        a.finish();
      } catch {
        /* 終わりのない動き（infinite）は止めて最初に戻す */
        a.cancel();
      }
    }
    const PSEUDO = pseudo ? ['::before', '::after', '::placeholder', '::marker'] : [];
    const els = [...document.querySelectorAll('body *')].flatMap((el) => [[el, ''] as const, ...PSEUDO.map((p) => [el, p] as const)]);
    const first = getComputedStyle(document.body);
    const props: string[] = [];
    for (let i = 0; i < first.length; i++) props.push(first[i]!);
    (window as W).__sd = { els, props };
    const pathOf = (el: Element): string => {
      const parts: string[] = [];
      for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
        const i = e.parentElement ? [...e.parentElement.children].indexOf(e) : 0;
        parts.push(`${e.tagName.toLowerCase()}${e.classList.length ? '.' + [...e.classList].join('.') : ''}:${i}`);
      }
      return parts.reverse().join('>');
    };
    return {
      paths: els.map(([el, p]) => pathOf(el) + p),
      inline: els.map(([el, p]) => (p ? '' : (el.getAttribute('style') ?? ''))),
      props,
    };
  }, pseudo);
  const styles: string[] = [];
  for (let from = 0; from < head.paths.length; from += 400) {
    styles.push(...(await page.evaluate(([from, to]) => {
      const { els, props } = (window as W).__sd!;
      return els.slice(from, to).map(([el, p]) => {
        const cs = getComputedStyle(el, p || null);
        return props.map((q) => cs.getPropertyValue(q)).join('\u0001');
      });
    }, [from, from + 400] as const)));
  }
  return { ...head, styles };
}

interface Extra {
  pseudo: boolean;
  states: string[];
  media: string[];
}

/** 操作できる要素すべてに、疑似クラス（hover など）を強制する */
async function forceStates(page: Page, states: string[]): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'a[href], button, input, select, textarea, summary, label, [tabindex], [role="button"], [role="tab"], [role="switch"], [role="menuitem"]' });
  for (const nodeId of nodeIds) await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: states });
}

/** クラス名だけ違うのは書き換えのうちなので、パスの比較ではクラスを外す */
const bare = (p: string): string => p.replace(/\.[^:>]+:/g, ':');

async function open(browser: Browser, url: string, shot: { steps?: PlannedShot['scenario']['steps']; ready?: PlannedShot['scenario']['ready']; seed?: PlannedShot['scenario']['seed'] }, viewport: ViewportName, theme: ThemeName, appReady: string, extra: Extra): Promise<{ s: Snap; close: () => Promise<void> }> {
  const { context, page } = await newPage(browser, { viewport, theme, storage: appStorage(shot.seed) });
  if (extra.media.length) {
    await page.emulateMedia({
      ...(extra.media.includes('forced-colors') ? { forcedColors: 'active' as const } : {}),
      ...(extra.media.includes('contrast-more') ? { contrast: 'more' as const } : {}),
      ...(extra.media.includes('reduced-motion') ? { reducedMotion: 'reduce' as const } : {}),
    });
  }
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
  if (extra.states.length) await forceStates(page, extra.states);
  await page.waitForTimeout(400);
  return { s: await snap(page, extra.pseudo), close: () => context.close() };
}

/** 片方にだけある CSS 変数（`--*`）。足した・消した変数そのものは見た目を変えないので、知らせるだけにする */
function varsOnlyIn(a: Snap, b: Snap): { added: string[]; removed: string[] } {
  const isVar = (p: string): boolean => p.startsWith('--');
  const as = new Set(a.props), bs = new Set(b.props);
  return { added: b.props.filter((p) => isVar(p) && !as.has(p)), removed: a.props.filter((p) => isVar(p) && !bs.has(p)) };
}

/** 両方にある性質の値を比べる（CSS 変数を足し引きしたときは、両方にあるものだけ） */
function compare(a: Snap, b: Snap): string[] {
  const out: string[] = [];
  const std = (ps: string[]): string => ps.filter((p) => !p.startsWith('--')).join();
  if (std(a.props) !== std(b.props)) return ['プロパティの並びが違います（ブラウザが違う？）'];
  if (a.paths.length !== b.paths.length || a.paths.some((p, i) => bare(p) !== bare(b.paths[i]!))) {
    const i = a.paths.findIndex((p, j) => bare(p) !== bare(b.paths[j] ?? ''));
    return [`DOM の形が違います（要素 ${a.paths.length} / ${b.paths.length}、最初の違い ${a.paths[i] ?? '-'} ⇔ ${b.paths[i] ?? '-'}）`];
  }
  const same = a.props.join() === b.props.join();
  const bi = new Map(b.props.map((p, j) => [p, j] as const));
  const common = a.props.flatMap((p, j) => (bi.has(p) ? [[p, j, bi.get(p)!] as const] : []));
  for (let i = 0; i < a.styles.length; i++) {
    if (same && a.styles[i] === b.styles[i]) continue;
    const av = a.styles[i]!.split('\u0001');
    const bv = b.styles[i]!.split('\u0001');
    const diffs = common.flatMap(([p, ja, jb]) => (av[ja] === bv[jb] ? [] : [`${p}: ${av[ja]} → ${bv[jb]}`]));
    if (!diffs.length) continue;
    out.push(`${b.paths[i]}${a.inline[i] ? `  [style="${a.inline[i]}"]` : ''}\n      ${diffs.slice(0, 8).join('\n      ')}${diffs.length > 8 ? `\n      …ほか ${diffs.length - 8}` : ''}`);
  }
  return out;
}

async function main(): Promise<number> {
  const { filters, values } = parseCli({ base: { type: 'string' }, head: { type: 'string' }, gallery: { type: 'boolean' }, seen: { type: 'string' }, jobs: { type: 'string' }, 'sb-base': { type: 'string' }, 'sb-head': { type: 'string' }, only: { type: 'string' }, pseudo: { type: 'boolean' }, states: { type: 'string' }, media: { type: 'string' } });
  const list = (v: unknown): string[] => (typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
  const extra: Extra = { pseudo: !!values.pseudo, states: list(values.states), media: list(values.media) };
  for (const m of extra.media) if (!['forced-colors', 'contrast-more', 'reduced-motion'].includes(m)) throw new Error(`--media は forced-colors / contrast-more / reduced-motion: ${m}`);
  for (const st of extra.states) if (!['hover', 'focus', 'focus-visible', 'focus-within', 'active', 'visited'].includes(st)) throw new Error(`--states は hover / focus / focus-visible / focus-within / active / visited: ${st}`);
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
        a = await open(browser, new URL(it.url, it.base).href, it.shot, it.viewport, it.theme, it.ready, extra);
        b = await open(browser, new URL(it.url, it.head).href, it.shot, it.viewport, it.theme, it.ready, extra);
        for (const v of a.s.inline) if (v) seen.add(v);
        const d = compare(a.s, b.s);
        const vars = varsOnlyIn(a.s, b.s);
        const note = (vars.added.length ? `  （足した変数 ${vars.added.join(' ')}）` : '') + (vars.removed.length ? `  （消した変数 ${vars.removed.join(' ')}）` : '');
        if (d.length) {
          bad++;
          console.log(`✗ ${it.id}（${d.length} 要素）\n  ${d.slice(0, 12).join('\n  ')}${d.length > 12 ? `\n  …ほか ${d.length - 12} 要素` : ''}`);
        } else console.log(`✓ ${it.id}（${a.s.paths.length} 要素）${note}`);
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
