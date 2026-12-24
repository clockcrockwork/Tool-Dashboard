/**
 * Cloudflare Workers の入口（`wrangler.toml` の `main`）. 入口のファイルから出してよいのは、ハンドラーとクラスだけ: 文字列や数の
 * 定数を export すると、Cloudflare の実行環境（workerd）が起動しない（2026-12-24 のレビューで見つかった。`deploy --dry-run` は通る）.
 */
export { default, ShareRoom } from './relay';
