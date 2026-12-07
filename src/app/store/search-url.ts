/**
 * 検索の独自URLの判定（検索ウィジェットの実行時と、設定欄の検査で同じもの。レビュー 2026-12-05 #22: 設定欄では OK と出たのに
 * 実行時は無効で、黙って Google で検索していた）.
 *
 * http(s)（大文字小文字は問わない）で、`%s` が path・query・fragment にあるときだけ使う。host・port には入れない（打った語が
 * ドメイン名として引かれるため、review 2026-12-04 #22。port の位置でも理由は「サイト名の部分」: 2026-12-06 #22 では
 * 「https で始まるものに」と出ていた）。`%s` はいくつあってもすべて検索語にする。
 */
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export type CustomUrlCheck = 'ok' | 'empty' | 'scheme' | 'nomark' | 'host';

export function checkCustomUrl(url: unknown): CustomUrlCheck {
  const s = text(url);
  if (!s) return 'empty';
  if (!/^https?:\/\//i.test(s) || /\s/.test(s)) return 'scheme';
  if (!s.includes('%s')) return 'nomark';
  // From `://` to the first `/`, `?` or `#`: user name, host and port.
  if (/^https?:\/\/[^/?#]*%s/i.test(s)) return 'host';
  const tok = 'lgdq0query';
  try {
    const u = new URL(s.replaceAll('%s', tok));
    return (u.host + u.username + u.password).toLowerCase().includes(tok) ? 'host' : 'ok';
  } catch { return 'scheme'; }
}

export function isCustomUrl(url: unknown): boolean {
  return checkCustomUrl(url) === 'ok';
}

/** The custom URL with every `%s` replaced by the encoded words. */
export function fillCustomUrl(url: string, enc: string): string {
  return url.trim().replaceAll('%s', enc);
}
