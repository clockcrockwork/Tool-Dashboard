#!/usr/bin/env node
/**
 * Checks a deployed site against the local build in `dist/` (docs/lgd/deploy.md「置いたあとの確認」):
 * the same version is served, every file the Service Worker lists (the ones it keeps first, the fonts, the local AI's parts)
 * is there with the same contents, the headers of `_headers` are there, and a
 * file that does not exist answers 404 (not the page, which the Service Worker would keep as a script).
 * Usage: npm run check:deploy -- <URL> [--wait <seconds>]   (--wait: a new deployment can take a moment to appear)
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const DIST = resolve(import.meta.dirname, '../dist');
const args = process.argv.slice(2);
const at = args.indexOf('--wait');
const wait = at < 0 ? 0 : Number(args[at + 1]);
const target = args.find((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
if (!target || !/^https?:\/\//.test(target) || !URL.canParse(target) || !Number.isFinite(wait) || !existsSync(join(DIST, 'sw.js'))) {
  console.error('usage: npm run check:deploy -- <URL> [--wait <seconds>]   (after npm run build; the URL starts with https://)');
  process.exit(2);
}
const base = new URL(target.endsWith('/') ? target : target + '/');
const get = (path) => fetch(new URL(path, base), { cache: 'no-store', signal: AbortSignal.timeout(60_000) });
const versionOf = (code) => /"version":"(\w+)"/.exec(code)?.[1] ?? '';
const local = readFileSync(join(DIST, 'sw.js'), 'utf8');
const version = versionOf(local);
/** @returns {string[]} */
const listed = (key) => JSON.parse(new RegExp(`"${key}":(\\[[^\\]]*\\])`).exec(local)?.[1] ?? '[]');

let failed = 0;
const say = (ok, what, detail = '') => { if (!ok) failed++; console.log((ok ? 'OK  ' : 'NG  ') + what + (ok || !detail ? '' : ' … ' + detail)); };

let served = '';
let type = '';
for (const until = Date.now() + wait * 1000; ;) {
  try {
    const res = await get('sw.js');
    type = res.headers.get('content-type') ?? '';
    served = res.ok ? versionOf(await res.text()) : 'HTTP ' + res.status;
  } catch (e) { served = String(e); }
  if (served === version || Date.now() >= until) break;
  await new Promise(r => setTimeout(r, 5000));
}
say(served === version, '手元の dist と同じ版', `配信: ${served || 'なし'}、手元: ${version}`);
say(/javascript/.test(type), 'sw.js の種類が JavaScript', type);

try {
  const page = await get('./');
  const html = await page.text();
  say(page.ok && html.includes('id="app"'), 'ページが開く', 'HTTP ' + page.status);
  for (const line of readFileSync(join(DIST, '_headers'), 'utf8').split('\n')) {
    const m = /^\s+([\w-]+):\s*(.+)$/.exec(line);
    if (m) say(page.headers.get(m[1]) === m[2].trim(), 'ヘッダー ' + m[1], page.headers.get(m[1]) ?? 'なし');
  }
  const lost = await get('assets/lgd-no-such-file.js');
  say(lost.status === 404, '無いファイルは 404', 'HTTP ' + lost.status);
  const manifest = await get('manifest.webmanifest');
  say(manifest.ok && /json/.test(manifest.headers.get('content-type') ?? ''), 'マニフェスト', 'HTTP ' + manifest.status);

  for (const [key, what] of [['precache', 'Service Worker が先に取るファイル'], ['fonts', 'フォント'], ['lazy', 'ローカルAIの部品']]) {
    const files = listed(key);
    const bad = await wrong(files);
    say(files.length > 0 && bad.length === 0, `${what}（${files.length} 個）が手元と同じ中身`, bad.slice(0, 5).join('、') || '一覧が空');
  }
} catch (e) { say(false, '配信元につながる', String(e)); }
process.exit(failed ? 1 : 0);

/** The files that are missing or differ from `dist/`. A page is not compared: the host may add its own tag (Web Analytics). */
async function wrong(files) {
  const bad = [];
  const queue = [...files];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let f = queue.pop(); f !== undefined; f = queue.pop()) {
      const res = await get(f);
      const body = Buffer.from(await res.arrayBuffer());
      if (!res.ok) bad.push(`${f} (HTTP ${res.status})`);
      else if (!f.endsWith('.html') && !body.equals(readFileSync(join(DIST, f)))) bad.push(`${f} (中身が違う)`);
    }
  }));
  return bad;
}
