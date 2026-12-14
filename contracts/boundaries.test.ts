import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

const eslint = new ESLint();
// Typed lint is slow under a loaded machine (full `npm run check`); give it room instead of flaking at 5 s.
const LINT_TIMEOUT_MS = 30_000;
it('rejects browser globals and indirect global access in core', async () => {
  for (const code of [
    'document.title = "probe";', 'window.localStorage.getItem("probe");',
    'localStorage.getItem("probe");', 'indexedDB.open("probe");',
    'globalThis.document.title = "probe";', 'globalThis["localStorage"].clear();',
    'const host = globalThis; void host;', 'self.navigator.language;',
  ]) {
    const [result] = await eslint.lintText(code, { filePath: 'src/core/operations.ts' });
    expect(result?.messages.some(m => m.ruleId === 'no-restricted-globals'), code).toBe(true);
  }
}, LINT_TIMEOUT_MS);
it('checks TS and Vue negative fixtures with typed lint', async () => {
  for (const [filePath, code] of [
    ['src/core/operations.ts', 'export const bad: any = 1;'],
    ['src/App.vue', '<script setup lang="ts">\nconst bad: any = 1;\nvoid bad;\n</script>\n<template><main>Probe</main></template>'],
  ] as const) {
    const [result] = await eslint.lintText(code, { filePath });
    expect(result?.messages.some(m => m.ruleId === '@typescript-eslint/no-explicit-any')).toBe(true);
  }
}, LINT_TIMEOUT_MS);
it('rejects host imports and Parts/Tokens dependencies', async () => {
  for (const [filePath, code] of [
    ['src/core/operations.ts', 'import "vue";'],
    ['src/core/operations.ts', 'import "node:fs";'],
    ['src/core/operations.ts', 'import { readFileSync } from "fs"; export const read = readFileSync;'],
    ['src/core/operations.ts', 'import "../App.vue";'],
    ['src/core/parts.ts', 'import "./operations";'],
    ['src/core/tokens.ts', 'import "../tools/color/definition";'],
  ] as const) {
    const [result] = await eslint.lintText(code, { filePath });
    expect(result?.messages.some(m => m.ruleId === 'no-restricted-imports')).toBe(true);
  }
}, LINT_TIMEOUT_MS);

it('rejects dynamic imports in core', async () => {
  const [result] = await eslint.lintText('export async function bad() { return await import("vue"); }', { filePath: 'src/core/operations.ts' });
  expect(result?.messages.some(m => m.ruleId === 'no-restricted-syntax')).toBe(true);
}, LINT_TIMEOUT_MS);

// S10 (no fixed look in code) applies everywhere in src, and each block with its own no-restricted-syntax keeps both
// its rule and S10 (a later flat-config block replaces the whole list).
it('rejects fixed looks written in code, together with the other syntax rules', async () => {
  const S10 = /^S10:/;
  for (const [filePath, code] of [
    ['src/app/shell/cover.ts', 'declare const el: HTMLElement; el.style.color = "red";'],
    ['src/app/shell/cover.ts', 'export const p = { style: `color: red` };'],
    ['src/app/shell/cover.ts', 'declare const el: HTMLElement; el.setAttribute("style", "color: red");'],
    ['src/app/shell/cover.ts', 'declare const el: HTMLElement; el.style.setProperty("color", "red");'],
    ['src/core/operations.ts', 'declare const el: { style: { color: string } }; el.style.color = "red";'],
    ['src/widgets/today/today.ts', 'export const p = { style: { color: "red" } };'],
    ['src/App.vue', '<script setup lang="ts">\nimport { h } from "vue";\nexport const n = h("div", { style: "color: red" });\n</script>\n<template><main>Probe</main></template>'],
  ] as const) {
    const [result] = await eslint.lintText(code, { filePath });
    expect(result?.messages.some(m => m.ruleId === 'no-restricted-syntax' && S10.test(m.message)), `${filePath}: ${code}`).toBe(true);
  }
  // CSS variables are how a changing value reaches CSS: allowed
  const [ok] = await eslint.lintText('declare const el: HTMLElement; el.style.setProperty("--tw", "3");', { filePath: 'src/app/shell/cover.ts' });
  expect(ok?.messages.filter(m => m.ruleId === 'no-restricted-syntax')).toEqual([]);
  // the widgets' own syntax rule (G5) is still there next to S10
  const [g5] = await eslint.lintText('declare const d: { ui: { t: number } }; export const t = d.ui.t;', { filePath: 'src/widgets/today/today.ts' });
  expect(g5?.messages.some(m => m.ruleId === 'no-restricted-syntax' && /useShownNow/.test(m.message))).toBe(true);
}, LINT_TIMEOUT_MS);

// The v0 Dexie repository and its 'records' lint guard were removed with the Stage 1b board
// (widget-schema-v0 §0 R8): persistence is now sectioned through src/app/store/persist.ts.
