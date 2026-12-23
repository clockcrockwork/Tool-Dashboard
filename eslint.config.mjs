import { builtinModules } from 'node:module';
import pluginVue from 'eslint-plugin-vue';
import { withVueTs, vueTsConfigs } from '@vue/eslint-config-typescript';

/**
 * S10（docs/lgd/rules.md）のコード側: 決まった見た目をコードで書かない。決まった見た目はクラスへ
 * （src/app/styles/parts.css の u-* か、部品の <style scoped>）。変わる値はテンプレートの :style か、
 * CSS の変数（style.setProperty('--…', …)）で渡す。テンプレート側は scripts/check-rules.mjs が見る。
 * no-restricted-syntax は設定のあとのものが前のものを置き換えるので、ほかの no-restricted-syntax にもこれを足す。
 */
const S10_FIX = 'S10: put a fixed look in a class (src/app/styles/parts.css u-*, or <style scoped>); pass a changing value through :style or a CSS variable.';
const S10_SYNTAX = [
  { selector: "Property:matches([key.name='style'], [key.value='style']):matches([value.type='Literal'], [value.type='TemplateLiteral'])", message: S10_FIX },
  { selector: "Property:matches([key.name='style'], [key.value='style']) > ObjectExpression > Property:matches([value.type='Literal'], [value.type='TemplateLiteral'][value.expressions.length=0])", message: S10_FIX },
  { selector: "AssignmentExpression > MemberExpression.left:matches([property.name='style'], [property.name='cssText'], [object.property.name='style'])", message: S10_FIX },
  { selector: "CallExpression[callee.property.name='setProperty'][callee.object.property.name='style']:not([arguments.0.value=/^--/])", message: S10_FIX },
  { selector: "CallExpression[callee.property.name='setAttribute'][arguments.0.value='style']", message: S10_FIX },
  { selector: "CallExpression[callee.object.name='Object'][callee.property.name='assign'][arguments.0.property.name='style']", message: S10_FIX },
];

/**
 * G1（docs/lgd/rules.md）の実行環境の側（P4e）: 利用者のコードを動かす場所（Worker・iframe の srcdoc / sandbox）を作れるのは
 * スクリプトの実エンジン `src/widgets/script/sandbox.ts` だけ（同じ realm で動かさない・通信を止める CSP を一か所で守る）。
 * 例外はローカルAIの推論の Worker（P4f）: 中身は同梱した WebLLM だけで利用者のコードは動かさない。作れるのは
 * `src/widgets/localai/real/browser.ts` だけで、そこでも iframe・srcdoc は作れない（`G1_NO_FRAME`）。
 * no-restricted-syntax は置き換えなので、S10_SYNTAX と同じく各ブロックに足す（`RESTRICTED_SYNTAX`）。
 */
const G1_FIX = 'G1: a place that runs code (Worker, iframe srcdoc/sandbox) is made only by src/widgets/script/sandbox.ts (engine.ts boundary, P4e); the local AI worker (bundled code only) only by src/widgets/localai/real/browser.ts (P4f).';
const G1_SYNTAX = [
  { selector: "NewExpression[callee.name=/^(Worker|SharedWorker)$/]", message: G1_FIX },
  { selector: "AssignmentExpression > MemberExpression.left[property.name='srcdoc']", message: G1_FIX },
  { selector: "CallExpression[callee.property.name='setAttribute'][arguments.0.value=/^(srcdoc|sandbox)$/]", message: G1_FIX },
  { selector: "CallExpression[callee.property.name='createElement'][arguments.0.value='iframe']", message: G1_FIX },
];
const G1_NO_FRAME = G1_SYNTAX.slice(1);
const RESTRICTED_SYNTAX = [...S10_SYNTAX, ...G1_SYNTAX];
const G5_SYNTAX = {
  selector: "MemberExpression[property.name='t'][object.type='MemberExpression'][object.property.name='ui']",
  message: 'Read the time through useShownNow / useShownBy(d, id, BY_MINUTE | BY_HOUR | BY_DAY) in src/widgets/shared/time.ts (docs/lgd/idle.md).',
};

export default withVueTs(
  { rootDir: import.meta.dirname },
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**', 'prototype.jsx', 'design/**', 'vrt/.cache/**', 'vrt/actual/**', 'vrt/diff/**', 'vrt/report/**', 'vrt/baselines/**', 'storybook-static/**', 'test-results/**', 'pw-tmp.config.ts'] },
  pluginVue.configs['flat/recommended'],
  vueTsConfigs.recommendedTypeChecked,
  {
    // Templates mirror the Claude Design prototype markup; whitespace between inline elements is
    // visible, so formatting rules that insert line breaks are disabled (docs/lgd/development-flow.md).
    files: ['**/*.vue'],
    rules: {
      'vue/max-attributes-per-line': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/multiline-html-element-content-newline': 'off',
      'vue/html-closing-bracket-newline': 'off',
      'vue/first-attribute-linebreak': 'off',
    },
  },
  {
    // S10: no fixed look written in code (the template side is in scripts/check-rules.mjs).
    // Kept before the blocks below that set their own no-restricted-syntax (they repeat S10_SYNTAX), since a later block replaces it.
    files: ['src/**/*.ts', 'src/**/*.vue'],
    ignores: ['**/*.test.ts'],
    rules: { 'no-restricted-syntax': ['error', ...RESTRICTED_SYNTAX] },
  },
  {
    files: ['src/core/**/*.ts', 'src/tools/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      'no-restricted-globals': ['error', ...['window', 'document', 'localStorage', 'sessionStorage', 'indexedDB', 'navigator', 'globalThis', 'self'].map(name => ({ name, message: 'Inject a narrow host-independent port instead.' }))],
      'no-restricted-syntax': ['error', { selector: 'ImportExpression', message: 'Core dependencies must be statically reviewable.' }, ...RESTRICTED_SYNTAX],
      'no-restricted-imports': ['error', { paths: builtinModules, patterns: [
        { group: ['vue', 'vue/**', '@vue/**', 'vite', 'hono', 'hono/**', '@cloudflare/*', 'cloudflare:*', 'node:*', '**/*.vue', '**/web/**', '**/board/**'], message: 'Core must be platform independent.' },
      ] }],
    },
  },
  {
    files: ['src/core/parts.ts', 'src/core/tokens.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['*'], message: 'Parts and tokens are dependency-free declarations.' }] }],
    },
  },
  // ---- Dashboard guardrails (docs/lgd/rules.md). Each rule names the one place that owns the API. ----
  {
    // Never run code from strings anywhere (script widget: R17, #16).
    files: ['src/**/*.ts', 'src/**/*.vue'],
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
    },
  },
  {
    // Widgets and the shell go through the shared layers, never the browser APIs directly.
    files: ['src/widgets/**/*.ts', 'src/widgets/**/*.vue', 'src/app/shell/**/*.ts', 'src/app/shell/**/*.vue', 'src/app/parts/**/*.ts', 'src/app/parts/**/*.vue'],
    ignores: ['**/*.test.ts', '**/test-*.ts'],
    rules: {
      'no-restricted-globals': ['error',
        { name: 'localStorage', message: 'Saving goes through the store (src/app/store/persist.ts, cfg/data via useWidget).' },
        { name: 'sessionStorage', message: 'Unsaved state belongs in d.ui or runtimeOf(d), not sessionStorage.' },
        { name: 'indexedDB', message: 'Large records go through src/app/store/records.ts (asyncRecord in src/widgets/shared/record.ts).' },
        { name: 'Notification', message: 'Notices go through notify()/askPerm (src/app/runtime/notify.ts, permission.ts).' },
        { name: 'fetch', message: 'Network goes through an adapter.ts boundary (P4); widgets use src/widgets/shared/source.ts.' },
        { name: 'XMLHttpRequest', message: 'Network goes through an adapter.ts boundary (P4).' },
        { name: 'WebSocket', message: 'Network goes through an adapter.ts boundary (P4).' },
        { name: 'EventSource', message: 'Network goes through an adapter.ts boundary (P4).' },
        { name: 'RTCPeerConnection', message: 'Network goes through an adapter.ts boundary (P4g: src/widgets/share/net/adapter.ts).' },
        { name: 'BroadcastChannel', message: 'Tabs talk through a channel the adapter.ts makes (P4g) or src/app/store/records.ts.' },
        { name: 'caches', message: 'Cache Storage belongs to the Service Worker (src/sw/sw.ts); a page reads it through an injected port.' },
      ],
      'no-restricted-properties': ['error',
        { object: 'navigator', property: 'clipboard', message: 'Copy with copyText() (src/app/store/copy.ts); reading the clipboard goes through askPerm + a device.ts.' },
        { object: 'window', property: 'localStorage', message: 'Saving goes through the store.' },
        { object: 'window', property: 'fetch', message: 'Network goes through an adapter.ts boundary.' },
        { object: 'Math', property: 'random', message: 'Use crypto.getRandomValues (dev flow ch.4 時刻・乱数); visual/audio noise lives in a device.ts.' },
        { object: 'navigator', property: 'sendBeacon', message: 'No outbound sends from widgets.' },
        { object: 'navigator', property: 'getBattery', message: 'Device values are read by a Feed in a device.ts (docs/lgd/data-feeds.md).' },
        { object: 'navigator', property: 'storage', message: 'Device values are read by a Feed in a device.ts (docs/lgd/data-feeds.md).' },
        { object: 'navigator', property: 'deviceMemory', message: 'Device values are read by a Feed in a device.ts (docs/lgd/data-feeds.md).' },
        { object: 'performance', property: 'memory', message: 'Device values are read by a Feed in a device.ts (docs/lgd/data-feeds.md).' },
      ],
      'no-restricted-imports': ['error', { patterns: [
        { group: ['dexie'], message: 'IndexedDB is owned by src/app/store/records.ts.' },
        { group: ['**/relay/src/*'], message: 'Widgets talk to the RSS relay over HTTP only (src/widgets/rss/adapter.ts).' },
        { group: ['**/styles/dashboard.css'], message: 'dashboard.css is imported once by the app (and never edited).' },
      ] }],
    },
  },
  {
    // G5 (#30 何も起きなければ何もしない): a widget does not read the 1-second clock directly, so it is not redrawn every
    // second while it is on another screen, unplaced, in a background tab, or when it only changes by the minute/hour/day.
    files: ['src/widgets/**/*.ts', 'src/widgets/**/*.vue'],
    ignores: ['**/*.test.ts', 'src/widgets/shared/time.ts', 'src/widgets/clock/ClockFullScreen.vue', 'src/widgets/slides/status.ts'],
    rules: {
      'no-restricted-syntax': ['error', G5_SYNTAX, ...RESTRICTED_SYNTAX],
    },
  },
  {
    // G1 (P4e): the one place that makes the sandbox (a hidden iframe with scripts only and a Worker in it).
    files: ['src/widgets/script/sandbox.ts'],
    rules: { 'no-restricted-syntax': ['error', G5_SYNTAX, ...S10_SYNTAX] },
  },
  {
    // G1 (P4f): the local AI's inference worker (WebLLM, bundled; never user code) and the device values it needs
    // (navigator.storage for the free space and persist(), Cache Storage / OPFS through the drivers). Only this file.
    files: ['src/widgets/localai/real/browser.ts'],
    rules: { 'no-restricted-syntax': ['error', G5_SYNTAX, ...S10_SYNTAX, ...G1_NO_FRAME], 'no-restricted-properties': 'off' },
  },
  {
    // Device seams that legitimately touch the browser API (each is the single owner for its widget).
    files: ['src/widgets/clip/device.ts', 'src/widgets/mixer/device.ts', 'src/widgets/meter/device.ts', 'src/widgets/**/adapter.ts'],
    rules: { 'no-restricted-properties': 'off', 'no-restricted-globals': 'off' },
  },
  {
    // P4d: the RSS relay (Cloudflare Workers) is deployed on its own; it must not pull in the app (nor the app the relay).
    files: ['relay/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [
        { group: ['../src/*', '../../src/*', '**/src/app/*', '**/src/widgets/*'], message: 'relay/ is deployed alone (wrangler); keep it free of app imports.' },
      ] }],
    },
  },
);
