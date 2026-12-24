import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 入口（`wrangler.toml` の `main`）は、Cloudflare の実行環境が受け付けるもの（ハンドラーとクラス）だけを出す. */
describe('中継の入口', () => {
  const toml = readFileSync(join(import.meta.dirname, 'wrangler.toml'), 'utf8');
  const main = /^main = "(.+)"$/m.exec(toml)?.[1] ?? '';

  it('出すのはハンドラーとクラスだけ（文字列の定数があると起動しない）', async () => {
    const entry = await import(join(import.meta.dirname, main)) as Record<string, unknown>;
    const bad = Object.entries(entry).filter(([, v]) => typeof v !== 'function' && typeof (v as { fetch?: unknown } | null)?.fetch !== 'function');
    expect(bad.map(([k]) => k)).toEqual([]);
    expect(typeof (entry.default as { fetch?: unknown }).fetch).toBe('function');
  });
  it('wrangler.toml が名指しするクラス（受け渡しの部屋）を出す', async () => {
    const entry = await import(join(import.meta.dirname, main)) as Record<string, unknown>;
    const names = [...toml.matchAll(/^class_name = "(.+)"$/gm)].map(m => m[1] ?? '');
    expect(names).toEqual(['ShareRoom']);
    for (const n of names) expect(typeof entry[n]).toBe('function');
  });
});
