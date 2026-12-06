/** クイックリンクの表示 (prototype `links`). */
import { iconPath } from '../../app/registry/icons';
import type { LinkItem } from './data';

export type LinkView = { id: number; label: string; d: string; img: string; url: string | null; missing: string };

/**
 * The address a link opens, or why it cannot (review 2026-12-04 #22). `example.com` gets `https://`; only http(s) opens
 * (`javascript:`, `data:` … never). `why` is the reason shown when it does not open.
 *
 * Full-width letters typed with the Japanese input on (`ｈｔｔｐｓ：／／…`) are read as their ASCII forms (NFKC), and a
 * mail address (`user@example.com`, which would open example.com) or an address with a user name is not a link
 * (review 2026-12-05 #22).
 */
export function linkUrl(raw: string): { url: string | null; why: 'none' | 'scheme' | 'mail' | null } {
  const s = raw.normalize('NFKC').trim();
  if (!s) return { url: null, why: 'none' };
  if (/^(mailto:)?[^\s/@:]+@[^\s/@]+\.[^\s/@]+$/i.test(s)) return { url: null, why: 'mail' };
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/:]+:\d+(\/|$)/.test(s);
  const full = hasScheme ? s : 'https://' + s.replace(/^\/+/, '');
  if (!/^https?:\/\//i.test(full)) return { url: null, why: 'scheme' };
  try {
    const u = new URL(full);
    if (u.username || u.password) return { url: null, why: 'mail' };
    return u.hostname ? { url: full, why: null } : { url: null, why: 'scheme' };
  } catch { return { url: null, why: 'scheme' }; }
}

export function linkView(l: LinkItem): LinkView {
  const u = linkUrl(l.url);
  const name = l.label || 'リンク';
  return {
    id: l.id,
    label: l.label || '名前のないリンク',
    d: iconPath(l.ic),
    img: l.img ?? '',
    url: u.url,
    missing: u.why === 'scheme' ? name + ' のURLは http:// か https:// で始まるものにしてください'
      : u.why === 'mail' ? name + ' はメールアドレスのようです。開くページのURL（https://〜）を入れてください'
        : name + ' のURLが未設定です',
  };
}
