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
 * S10 no inline appearance (P3f): a template in src (read with vue/compiler-sfc, so any quoting) has no static `style`
 *     (nor a `*-style` / `*Style` prop), and a bound `:style` / `v-bind="{ style }"` carries only values that change (no
 *     string of declarations, no property set to a fixed literal or switched between two, no script const of either).
 *     Code (.ts and .vue <script>) is checked by eslint (S10_SYNTAX in eslint.config.mjs). Fixed looks go to a class:
 *     a shared one in src/app/styles/parts.css (u-*) or one in the component's <style scoped>.
 *  G1 (template side, P4e) no <iframe> in a template in src: the place that runs code is made only by
 *     src/widgets/script/sandbox.ts (the code side is eslint's G1_SYNTAX).
 * S11 stacking uses the layer tokens (P3f-2): outside dashboard.css, a CSS file or a .vue <style> in src / .storybook
 *     sets z-index only to a layer token defined in overrides.css (`var(--z-sheet)`), `auto`, or a small local number
 *     (-1..5, stacking inside one part such as a table's fixed cells).
 */
import { createHash } from 'node:crypto';
import { parse as parseSfc, babelParse } from 'vue/compiler-sfc';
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
// テンプレートを Vue のパーサーで読み、属性の書き方（引用符・バッククォート・v-bind の形）に左右されずに見る。
// コード（.ts と .vue の <script>）は eslint の no-restricted-syntax（eslint.config.mjs の S10_SYNTAX）が見る。
const S10_FIX = 'put the fixed look in a class (src/app/styles/parts.css u-*, or the component\'s <style scoped>); keep only changing values in :style';
const isStyleName = (n) => n === 'style' || /-style$/i.test(n) || /[a-z]Style$/.test(n);
const DECL = /[a-z-]\s*:\s*\S/;
const fixedValue = (v) => v && (v.type === 'StringLiteral' || v.type === 'NumericLiteral' || (v.type === 'TemplateLiteral' && v.expressions.length === 0)
  || (v.type === 'UnaryExpression' && v.argument.type === 'NumericLiteral'));
/** 値がない（undefined / null）。片方だけが決まった値の切り替え（`k ? '1px' : undefined`）を見るため */
const noValue = (v) => v && ((v.type === 'Identifier' && v.name === 'undefined') || v.type === 'NullLiteral');
/** AST の中で代入し直される名前（`x = …`・`x += …`・`x++`） */
function reassigned(node, out = new Set()) {
  if (!node || typeof node.type !== 'string') return out;
  if (node.type === 'AssignmentExpression' && node.left.type === 'Identifier') out.add(node.left.name);
  if (node.type === 'UpdateExpression' && node.argument.type === 'Identifier') out.add(node.argument.name);
  for (const [k, v] of Object.entries(node)) {
    if (k === 'loc' || k === 'start' || k === 'end' || !v || typeof v !== 'object') continue;
    if (Array.isArray(v)) { for (const x of v) reassigned(x, out); } else reassigned(v, out);
  }
  return out;
}
/**
 * script の一番外の `const X = …` と、代入し直さない `let X = …`（決まった値の見た目を :style="X" や { padding: X } で渡して
 * いないか見るため）。`let` は script でもテンプレート（`@click="x = …"`）でも代入し直さないときだけ（代入し直すなら変わる値）。
 * computed や関数の戻り値、別名を通したものまではたどらない（docs/lgd/rules.md の S10 の限界、レビューで見る）
 */
function topConsts(desc) {
  const out = new Map();
  const tpl = desc.template?.content ?? '';
  for (const block of [desc.script, desc.scriptSetup]) {
    if (!block) continue;
    let ast;
    try { ast = babelParse(block.content, { sourceType: 'module', plugins: ['typescript'] }); } catch { continue; }
    const again = reassigned(ast.program);
    for (const st of ast.program.body) {
      const decl = st.type === 'ExportNamedDeclaration' ? st.declaration : st;
      if (decl?.type !== 'VariableDeclaration' || (decl.kind !== 'const' && decl.kind !== 'let')) continue;
      for (const d of decl.declarations) {
        if (d.id.type !== 'Identifier' || !d.init) continue;
        const name = d.id.name;
        if (decl.kind === 'let' && (again.has(name) || new RegExp(`(^|[^.\\w$])${name}\\s*(=(?!=)|\\+\\+|--|[-+*/]=)`).test(tpl))) continue;
        out.set(name, d.init);
      }
    }
  }
  return out;
}
/** :style に渡す式を見て、決まった見た目の書き込みを返す */
function fixedStyle(node, consts, seen = new Set()) {
  if (!node) return [];
  switch (node.type) {
    case 'TSAsExpression': case 'TSSatisfiesExpression': case 'ParenthesizedExpression': return fixedStyle(node.expression, consts, seen);
    case 'StringLiteral': return DECL.test(node.value) ? ['a string of declarations'] : [];
    case 'TemplateLiteral': return DECL.test(node.quasis.map(q => q.value.cooked).join('')) ? ['a string of declarations'] : [];
    case 'BinaryExpression': return node.operator === '+' ? [...fixedStyle(node.left, consts, seen), ...fixedStyle(node.right, consts, seen)] : [];
    case 'ArrayExpression': return node.elements.flatMap(e => fixedStyle(e, consts, seen));
    case 'ConditionalExpression': case 'LogicalExpression':
      return [...fixedStyle(node.consequent ?? node.left, consts, seen), ...fixedStyle(node.alternate ?? node.right, consts, seen)];
    case 'ObjectExpression': return node.properties.flatMap((p) => {
      if (p.type === 'SpreadElement') return fixedStyle(p.argument, consts, seen);
      const key = p.key?.name ?? p.key?.value;
      // 値が識別子なら、script の一番外の const / let の決まった値までたどる（{ padding: pad }、const pad = '8px'）
      const v = p.value?.type === 'Identifier' && consts.has(p.value.name) ? consts.get(p.value.name) : p.value;
      if (fixedValue(v)) return [`${key} set to a fixed value`];
      if (v?.type === 'ConditionalExpression' && [v.consequent, v.alternate].every(x => fixedValue(x) || noValue(x))) return [`${key} switched between fixed values (switch classes with :class instead)`];
      return [];
    });
    case 'Identifier': {
      if (seen.has(node.name) || !consts.has(node.name)) return [];
      seen.add(node.name);
      return fixedStyle(consts.get(node.name), consts, seen).map(m => `${m} (script variable ${node.name})`);
    }
    default: return [];
  }
}
function walkTpl(node, visit) {
  if (node.type === 1) visit(node);
  for (const c of node.children ?? []) walkTpl(c, visit);
}
const parseExpr = (code) => babelParse(`(${code})`, { sourceType: 'module', plugins: ['typescript'] }).program.body[0]?.expression;
for (const f of tracked.filter(f => /^src\/.*\.vue$/.test(f) && existsSync(join(ROOT, f)))) {
  const { descriptor: desc, errors: perr } = parseSfc(read(f), { filename: f });
  if (perr.length) { fail('S10', f, `could not parse the component: ${perr[0].message}`); continue; }
  if (!desc.template?.ast) continue;
  const consts = topConsts(desc);
  walkTpl(desc.template.ast, (el) => {
    // G1 (P4e): a place that runs code is made only by src/widgets/script/sandbox.ts (eslint G1_SYNTAX sees the code side).
    if (el.tag === 'iframe') fail('G1', `${f}:${el.loc.start.line}`, '<iframe> in a template; a place that runs code is made only by src/widgets/script/sandbox.ts (engine.ts boundary)');
    for (const p of el.props) {
      const where = `${f}:${p.loc.start.line}`;
      if (p.type === 6) {
        if (isStyleName(p.name)) fail('S10', where, `inline ${p.name}="${(p.value?.content ?? '').slice(0, 40)}"; ${S10_FIX}`);
        continue;
      }
      if (p.type !== 7 || p.name !== 'bind' || !p.exp) continue;
      const arg = p.arg?.type === 4 && p.arg.isStatic ? p.arg.content : null;
      if (p.arg && !arg) continue;
      let expr;
      try { expr = parseExpr(p.exp.content); } catch { fail('S10', where, 'could not read the bound expression'); continue; }
      let targets = [];
      if (arg && isStyleName(arg)) targets = [[arg, expr]];
      else if (!p.arg) {
        // v-bind="{ style: … }" / v-bind="attrs"（script の決まった値）
        const obj = expr?.type === 'Identifier' && consts.get(expr.name)?.type === 'ObjectExpression' ? consts.get(expr.name) : expr;
        if (obj?.type === 'ObjectExpression') for (const q of obj.properties) {
          const k = q.key?.name ?? q.key?.value;
          if (q.type !== 'SpreadElement' && typeof k === 'string' && isStyleName(k)) targets.push([k, q.value]);
        }
      }
      for (const [name, node] of targets) for (const m of fixedStyle(node, consts)) fail('S10', where, `:${name} has ${m}; ${S10_FIX}`);
    }
  });
}

// ---- S11 ----
// 重なりの層は overrides.css の :root にある --z-* だけ。部品の中だけの重なりは小さな数（-1〜5）で書いてよい。
const OVR = 'src/app/styles/overrides.css';
const zTokens = new Set([...read(OVR).matchAll(/^\s*(--z-[a-z-]+)\s*:/gm)].map(m => m[1]));
if (zTokens.size < 10) fail('S11', OVR, `could not read the layer tokens (found ${zTokens.size}); update the parser in scripts/check-rules.mjs`);
for (const f of tracked.filter(f => /^(src|\.storybook)\/.*\.(css|vue)$/.test(f) && f !== CSS && existsSync(join(ROOT, f)))) {
  const text = read(f);
  const css = f.endsWith('.vue') ? [...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n') : text;
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/z-index\s*:\s*([^;}]+)/g)) {
    const v = m[1].replace(/!important/, '').trim();
    const tok = /^var\((--z-[a-z-]+)\)$/.exec(v);
    if (tok ? zTokens.has(tok[1]) : (v === 'auto' || (/^-?\d+$/.test(v) && +v >= -1 && +v <= 5))) continue;
    fail('S11', f, `z-index: ${v}; use a layer token from ${OVR} (var(--z-…)), or a local number -1..5 for stacking inside one part`);
  }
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
// Every tracked file is read (an allow list of extensions misses new kinds of files, e.g. `_headers` or .sh); only binary files,
// design/ and the lockfile are left out. E-mail: any address but example domains (`example` as a label) and noreply@.
const BANNED = [
  /claude-(opus|sonnet|haiku|fable)-\d/i,
  /claude-\d[\d.-]*-(opus|sonnet|haiku|instant)/i,
  /(?<![A-Za-z0-9._%+-])(?!noreply@)[A-Za-z0-9._%+-]+@(?!(?:[A-Za-z0-9-]+\.)*example(?:\.|\b(?!-)))(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/i,
];
for (const f of tracked) {
  if (/\.(png|jpe?g|webp|gif|ico|woff2?)$/i.test(f) || f.startsWith('design/') || f === 'package-lock.json') continue;
  if (!existsSync(join(ROOT, f))) continue;
  const text = read(f);
  if (text.includes('\0')) continue; // binary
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
