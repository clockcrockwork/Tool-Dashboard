/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import toml from './wrangler.toml?raw';

/** 入口（`wrangler.toml` の `main`）は、Cloudflare の実行環境が受け付けるもの（ハンドラーとクラス）だけを出す. */
describe('中継の入口', () => {
  const main = /^main = "(.+)"$/m.exec(toml)?.[1] ?? '';

  const load = async () => await import(new URL('./' + main, import.meta.url).href) as Record<string, unknown>;

  it('出すのはハンドラーとクラスだけ（文字列の定数があると起動しない）', async () => {
    const entry = await load();
    const bad = Object.entries(entry).filter(([, v]) => typeof v !== 'function' && typeof (v as { fetch?: unknown } | null)?.fetch !== 'function');
    expect(bad.map(([k]) => k)).toEqual([]);
    expect(typeof (entry.default as { fetch?: unknown }).fetch).toBe('function');
  });
  it('wrangler.toml が名指しするクラス（受け渡しの部屋）を出す', async () => {
    const entry = await load();
    const names = [...toml.matchAll(/^class_name = "(.+)"$/gm)].map(m => m[1] ?? '');
    expect(names).toEqual(['ShareRoom']);
    for (const n of names) expect(typeof entry[n]).toBe('function');
  });
});
