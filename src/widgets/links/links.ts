/** クイックリンクの表示 (prototype `links`). */
import { iconPath } from '../../app/registry/icons';
import type { LinkItem } from './data';

export type LinkView = { id: number; label: string; d: string; img: string; url: string | null; missing: string };

/**
 * The address a link opens, or why it cannot (review 2026-12-04 #22). `example.com` gets `https://`; only http(s) opens
 * (`javascript:`, `data:` … never). `why` is the reason shown when it does not open.
 */
export function linkUrl(raw: string): { url: string | null; why: 'none' | 'scheme' | null } {
  const s = raw.trim();
  if (!s) return { url: null, why: 'none' };
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/:]+:\d+(\/|$)/.test(s);
  const full = hasScheme ? s : 'https://' + s.replace(/^\/+/, '');
  if (!/^https?:\/\//i.test(full)) return { url: null, why: 'scheme' };
  try {
    const u = new URL(full);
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
    missing: u.why === 'scheme' ? name + ' のURLは http:// か https:// で始まるものにしてください' : name + ' のURLが未設定です',
  };
}
