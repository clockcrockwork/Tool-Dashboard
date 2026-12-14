#!/usr/bin/env node
/**
 * Structural rules ESLint cannot see (docs/lgd/rules.md). Run: `npm run rules` (part of `npm run check` and CI).
 * Each failure names the rule id, the file and the fix. Add an exception only in EXCEPTIONS below, with a reason.
 *
 *  S1 dashboard.css is the prototype CSS verbatim: its hash is locked (edit overrides.css instead).
 *  S2 every implemented widget kind is in the registry, has a Storybook story and a VRT scenario.
 *  S3 every folder in src/widgets is a registry kind or a declared shared folder.
 *  S4 every <kind>/runner.ts is registered in WIDGET_RUNNERS; every <kind>/data.ts in WIDGET_DATA.
 *  S5 a .vue in src has no global <style> (only <style scoped>; shared CSS goes to src/app/styles/parts.css or overrides.css).
 *  S6 markdown tables have the same number of cells in every row as in the header.
 *  S7 relative markdown links point to existing files.
 *  S8 no personal data or model identifiers in tracked text files.
 *  S9 every large-record key a widget makes (`id + ':<suffix>'`) is in WIDGET_RECORDS (src/widgets/records.ts), with the
 *     kind of its folder, so its records go into the export and the reading (P3d).
 * S10 no inline appearance (P3f): a template in src has no static `style="…"` (nor a `*-style="…"` prop), a bound `:style`
 *     carries only values that change (no string of declarations, no property set to a fixed literal), and a .ts in src
 *     writes no CSS text (`style: '…: …'`, `.style.cssText`, `setAttribute('style', …)`). Fixed looks go to a class:
 *     a shared one in src/app/styles/parts.css (u-*) or one in the component's <style scoped>.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const errors = [];
const fail = (id, where, msg) => errors.push(`${id} ${where}: ${msg}`);

// ---- declared exceptions (keep short; every entry needs a reason) ----
const EXCEPTIONS = {
  /** Kinds shown in the default home board, so every home-* VRT scenario covers them (P1). */
  vrtByHomeBoard: ['weather', 'rain', 'search', 'links', 'memo'],
  /** Folders in src/widgets that are shared code, not a kind. */
  sharedDirs: ['shared', 'localai'],
};

// ---- S1 ----
const CSS = 'src/app/styles/dashboard.css';
const LOCK = 'scripts/rules/dashboard.css.sha256';
const hash = createHash('sha256').update(readFileSync(join(ROOT, CSS))).digest('hex');
const locked = read(LOCK).trim();
if (hash !== locked) fail('S1', CSS, `changed (sha256 ${hash.slice(0, 12)}… ≠ locked ${locked.slice(0, 12)}…). It is the prototype CSS verbatim: put changes in src/app/styles/overrides.css. If the prototype itself was re-ported, update ${LOCK} in the same commit and say so.`);

// ---- registry / widgets index ----
const registry = read('src/app/registry/registry.ts');
const regKinds = new Set([...registry.matchAll(/^ {4}([a-z]+): \{ n: '/gm)].map(m => m[1]));
const index = read('src/widgets/index.ts');
const block = (name) => {
  const i = index.indexOf(`export const ${name}`);
  if (i < 0) return '';
  return index.slice(i, index.indexOf('\n};', i));
};
const keysOf = (src) => new Set([...src.matchAll(/^ {2}([a-z]+):/gm)].map(m => m[1]));
const widgets = keysOf(block('WIDGETS'));
const runners = keysOf(block('WIDGET_RUNNERS'));
const dataDefs = keysOf(block('WIDGET_DATA'));
if (regKinds.size < 40) fail('S2', 'src/app/registry/registry.ts', `could not read the registry kinds (found ${regKinds.size}); update the parser in scripts/check-rules.mjs`);
if (widgets.size === 0) fail('S2', 'src/widgets/index.ts', 'could not read WIDGETS; update the parser in scripts/check-rules.mjs');

// ---- S2 ----
const scenarios = read('vrt/scenarios.ts');
const pascal = (k) => k[0].toUpperCase() + k.slice(1);
for (const k of widgets) {
  if (!regKinds.has(k)) fail('S2', `src/widgets/index.ts (${k})`, 'kind is not in the registry (src/app/registry/registry.ts)');
  if (!existsSync(join(ROOT, `src/gallery/stories/${pascal(k)}Widget.stories.ts`))) fail('S2', k, `no Storybook story src/gallery/stories/${pascal(k)}Widget.stories.ts`);
  if (!new RegExp(`\\b${k}\\b`).test(scenarios) && !EXCEPTIONS.vrtByHomeBoard.includes(k)) fail('S2', k, 'no VRT scenario mentions this kind (vrt/scenarios.ts); add one with a prototype baseline (skill lgd-vrt)');
}

// ---- S3 / S4 ----
for (const dir of readdirSync(join(ROOT, 'src/widgets'), { withFileTypes: true })) {
  if (!dir.isDirectory()) continue;
  const k = dir.name;
  if (EXCEPTIONS.sharedDirs.includes(k)) continue;
  if (!regKinds.has(k)) { fail('S3', `src/widgets/${k}`, 'folder is not a registry kind; shared code goes to src/widgets/shared (or declare it in EXCEPTIONS.sharedDirs with a reason)'); continue; }
  if (existsSync(join(ROOT, `src/widgets/${k}/runner.ts`)) && !runners.has(k)) fail('S4', `src/widgets/${k}/runner.ts`, 'not registered in WIDGET_RUNNERS (src/widgets/index.ts)');
  if (existsSync(join(ROOT, `src/widgets/${k}/data.ts`)) && !dataDefs.has(k)) fail('S4', `src/widgets/${k}/data.ts`, 'not registered in WIDGET_DATA (src/widgets/index.ts) — and add its shape to src/widgets/saved.test.ts');
}

// ---- tracked files ----
const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);

// ---- S5 ----
for (const f of tracked.filter(f => /^src\/.*\.vue$/.test(f))) {
  for (const m of read(f).matchAll(/<style\b([^>]*)>/g)) if (!/\bscoped\b/.test(m[1])) fail('S5', f, 'global <style> in a component; use <style scoped>, or src/app/styles/parts.css for a shared class');
}

// ---- S10 ----
const lineOf = (src, i) => src.slice(0, i).split('\n').length;
const S10_FIX = 'put the fixed look in a class (src/app/styles/parts.css u-*, or the component\'s <style scoped>); keep only changing values in :style';
for (const f of tracked.filter(f => /^src\/.*\.vue$/.test(f) && existsSync(join(ROOT, f)))) {
  const src = read(f);
  const tpl = src.slice(src.indexOf('<template>'), src.lastIndexOf('</template>'));
  const at = src.indexOf('<template>');
  for (const m of tpl.matchAll(/\s((?:[\w-]+-)?style)="([^"]*)"/g)) {
    if (src[at + m.index - 1] === ':' ) continue;
    fail('S10', `${f}:${lineOf(src, at + m.index)}`, `inline ${m[1]}="${m[2].slice(0, 40)}"; ${S10_FIX}`);
  }
  for (const m of tpl.matchAll(/(?::|v-bind:)style="([^"]*)"/g)) {
    const v = m[1];
    const where = `${f}:${lineOf(src, at + m.index)}`;
    // 宣言の文字列（'a: b'）、または性質に決まった値（{ height: '28%' } / { zIndex: 1 }）
    if ([...v.matchAll(/'([^']*)'/g)].some(q => /[a-z-]\s*:\s*\S/.test(q[1]))) fail('S10', where, `:style has a string of declarations; ${S10_FIX}`);
    for (const e of v.matchAll(/[{,]\s*([A-Za-z]+|'[^']+')\s*:\s*('[^']*'|-?\d+(?:\.\d+)?)\s*(?=[,}])/g)) fail('S10', where, `:style sets ${e[1]} to the fixed ${e[2]}; ${S10_FIX}`);
  }
}
for (const f of tracked.filter(f => /^src\/.*\.ts$/.test(f) && !/\.(test|stories)\.ts$/.test(f) && existsSync(join(ROOT, f)))) {
  const src = read(f);
  for (const m of src.matchAll(/\bstyle\s*:\s*'[^']*[a-z-]\s*:[^']*'|\.style\.cssText\s*=|setAttribute\(\s*'style'/g)) fail('S10', `${f}:${lineOf(src, m.index)}`, `CSS text in code; ${S10_FIX}`);
}

// ---- S6 / S7 ----
const mds = tracked.filter(f => f.endsWith('.md') && !f.startsWith('design/') && existsSync(join(ROOT, f)));
const cells = (line) => {
  // Split on | that is not escaped and not inside `code`.
  let n = 0, inCode = false;
  const s = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '`') inCode = !inCode;
    else if (s[i] === '\\') i++;
    else if (s[i] === '|' && !inCode) n++;
  }
  return n + 1;
};
for (const f of mds) {
  const lines = read(f).split('\n');
  let fence = false, head = 0;
  lines.forEach((line, i) => {
    if (/^\s*```/.test(line)) { fence = !fence; head = 0; return; }
    if (fence) return;
    const isRow = /^\s*\|.*\|\s*$/.test(line);
    if (!isRow) { head = 0; return; }
    if (head === 0) { head = cells(line); return; }
    const n = cells(line);
    if (n !== head) fail('S6', `${f}:${i + 1}`, `table row has ${n} cells, header has ${head}`);
  });
  for (const m of read(f).matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = m[1];
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const path = target.split('#')[0];
    if (!path) continue;
    if (!existsSync(resolve(ROOT, dirname(f), decodeURIComponent(path)))) fail('S7', f, `broken link ${target}`);
  }
}

// ---- S8 ----
const BANNED = [/claude-(opus|sonnet|haiku|fable)-\d/i, /[A-Za-z0-9._%+-]+@gmail\.com/i];
for (const f of tracked) {
  if (!/\.(ts|vue|md|mjs|json|yml|css|html)$/.test(f) || f.startsWith('design/') || f === 'package-lock.json') continue;
  if (!existsSync(join(ROOT, f))) continue;
  const text = read(f);
  for (const re of BANNED) if (re.test(text)) fail('S8', f, `contains ${re} (no personal data or model identifiers in the repo)`);
}

// ---- S9 ----
const recordsSrc = read('src/widgets/records.ts');
const recordKinds = new Map([...recordsSrc.matchAll(/^ {2}([a-z]+): \{ kind: '([a-z]+)'/gm)].map(m => [m[1], m[2]]));
if (recordKinds.size === 0) fail('S9', 'src/widgets/records.ts', 'could not read WIDGET_RECORDS; update the parser in scripts/check-rules.mjs');
for (const f of tracked.filter(f => /^src\/widgets\/[a-z]+\/.*\.ts$/.test(f) && !f.endsWith('.test.ts'))) {
  const k = f.split('/')[2];
  for (const m of read(f).matchAll(/\bid \+ ':([a-z]+)'/g)) {
    const kind = recordKinds.get(m[1]);
    if (kind === undefined) fail('S9', f, `record key suffix ':${m[1]}' is not in WIDGET_RECORDS (src/widgets/records.ts): add it with its clean, or the export leaves it out`);
    else if (kind !== k) fail('S9', f, `record key suffix ':${m[1]}' is declared for kind '${kind}' in WIDGET_RECORDS, not '${k}'`);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\n${errors.length} rule violation(s). See docs/lgd/rules.md.`);
  process.exit(1);
}
console.log(`rules: OK (${widgets.size} widget kinds, ${mds.length} markdown files)`);
