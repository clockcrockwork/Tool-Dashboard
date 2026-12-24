import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';
import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

const SW_SOURCE = 'src/sw/sw.ts';
const SW_FILE = 'sw.js';
/** For the host (Cloudflare Pages, docs/lgd/deploy.md), not for the app: `_headers` is not served, `404.html` answers 404. */
const HOST_FILES = new Set(['_headers', '404.html']);

function publicFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  try { walk(dir); } catch { /* no public dir */ }
  return out;
}

/**
 * PWA（P3c, docs/lgd/p3.md「P3c」）: builds `src/sw/sw.ts` as `sw.js` next to the page and writes into it what to cache —
 * the page, every built script and style, and the public files (manifest, icons); the `.woff2` fonts as a separate list
 * (kept when used, not fetched ahead); the local AI's parts (`assets/ai-*`, P4f) also as a list of their own, kept when used;
 * the legacy `.woff` fonts not at all. The version is a hash of all of it, so any
 * change to the build makes a new `sw.js` (the browser then installs it and the page shows 「新しい版があります」).
 * Only the app build: Storybook (its own input) and the tests do not get a service worker.
 */
function pwaPlugin(): Plugin {
  let cfg: ResolvedConfig;
  let on = false;
  return {
    name: 'lgd-pwa',
    apply: 'build',
    configResolved(c) {
      cfg = c;
      const opts = c.build.rollupOptions as { input?: unknown };
      const input = opts.input;
      on = input === undefined || (typeof input === 'string' ? input : JSON.stringify(input)).includes('index.html');
    },
    buildStart() {
      if (on) this.emitFile({ type: 'chunk', id: resolve(cfg.root, SW_SOURCE), fileName: SW_FILE });
    },
    writeBundle(opts, bundle) {
      if (!on || !(SW_FILE in bundle) || !('index.html' in bundle)) return;
      const out = opts.dir ?? cfg.build.outDir;
      const built = Object.keys(bundle).filter(f => f !== SW_FILE && !f.endsWith('.map'));
      const pub = cfg.publicDir ? publicFiles(cfg.publicDir).filter(f => !HOST_FILES.has(f)) : [];
      const files = [...new Set([...built, ...pub])].sort();
      const fonts = files.filter(f => f.endsWith('.woff2'));
      // The local AI's parts (P4f: the WebLLM worker ~6 MB, wllama and its wasm ~10 MB) are only for who prepares the AI.
      const lazy = files.filter(f => AI_FILE.test(f));
      const precache = files.filter(f => !f.endsWith('.woff2') && !f.endsWith('.woff') && !AI_FILE.test(f));
      const h = createHash('sha256');
      for (const f of files) h.update(f + '\0').update(readFileSync(join(out, f))).update('\0');
      const manifest = { version: h.digest('hex').slice(0, 16), precache, fonts, lazy };
      const path = join(out, SW_FILE);
      const code = readFileSync(path, 'utf8');
      if (!code.includes('__LGD_SW__')) throw new Error('lgd-pwa: __LGD_SW__ not found in ' + SW_FILE);
      writeFileSync(path, code.replace('__LGD_SW__', JSON.stringify(manifest)));
    },
  };
}

/** The local AI's built files (named by `aiNames`): not precached by the service worker, kept when used. */
const AI_FILE = /^assets\/ai-/;
const fromWllama = (ids: readonly string[]): boolean => ids.some(id => id.includes('/@wllama/wllama/'));
/**
 * Names the local AI's parts `assets/ai-*` (P4f): the inference worker (WebLLM inside), the wllama chunk and its wasm.
 * They are imported only when the AI is prepared; the name is how the service worker tells them apart (`pwaPlugin`).
 */
const aiNames = {
  chunkFileNames: (c: { moduleIds: readonly string[] }) => (fromWllama(c.moduleIds) ? 'assets/ai-wllama-[hash].js' : 'assets/[name]-[hash].js'),
  assetFileNames: (a: { names: readonly string[] }) => (a.names.some(n => n.endsWith('.wasm')) ? 'assets/ai-[name]-[hash][extname]' : 'assets/[name]-[hash][extname]'),
};

export default defineConfig({
  plugins: [vue(), pwaPlugin()],
  build: { rollupOptions: { output: aiNames } },
  worker: { format: 'es', rollupOptions: { output: { entryFileNames: 'assets/ai-[name]-[hash].js', chunkFileNames: 'assets/ai-[name]-[hash].js' } } },
  test: { include: ['src/**/*.test.ts', 'contracts/**/*.test.ts', 'relay/**/*.test.ts'] },
});
