import { describe, expect, it } from 'vitest';
import { addLink, initialLinks, linksData, removeLink, updateLink } from './data';
import { linkFieldErr, linkUrl, linkView } from './links';
import { iconPath } from '../../app/registry/icons';

describe('links', () => {
  it('initial items match the prototype', () => {
    expect(initialLinks().items.map(x => [x.label, x.ic, x.url])).toEqual([
      ['コード', 'code', ''], ['メール', 'mail', ''], ['ドキュメント', 'doc', ''], ['チャット', 'chat', ''], ['クラウド', 'cloud', ''],
    ]);
  });
  it('add / update / remove', () => {
    let d = addLink(initialLinks(), 10);
    expect(d.items.at(-1)).toEqual({ id: 10, label: '', ic: 'star', url: '' });
    d = updateLink(d, 10, { label: '社内', url: 'https://example.com', img: 'data:image/png;base64,AA' });
    expect(d.items.at(-1)).toEqual({ id: 10, label: '社内', ic: 'star', url: 'https://example.com', img: 'data:image/png;base64,AA' });
    d = updateLink(d, 10, { img: null });
    expect(d.items.at(-1)).toEqual({ id: 10, label: '社内', ic: 'star', url: 'https://example.com' });
    d = removeLink(d, 10);
    expect(d.items.map(x => x.id)).toEqual([1, 2, 3, 4, 5]);
  });
  it('view: label fallback, icon, URL check and the missing-URL toast', () => {
    const v = linkView({ id: 1, label: '', ic: 'mail', url: 'example.com' });
    expect(v.label).toBe('名前のないリンク');
    expect(v.d).toBe(iconPath('mail'));
    // No scheme: https:// is added (review 2026-12-04 #22), not 「未設定」.
    expect(v.url).toBe('https://example.com');
    expect(linkView({ id: 1, label: '', ic: 'mail', url: '' }).missing).toBe('リンク のURLが未設定です');
    expect(linkView({ id: 1, label: 'x', ic: 'mail', url: 'localhost:8080/a' }).url).toBe('https://localhost:8080/a');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://example.com', 'JavaScript:alert(1)']) {
      const b = linkView({ id: 1, label: 'x', ic: 'mail', url: bad });
      expect(b.url).toBeNull();
      expect(b.missing).toBe('x のURLは http:// か https:// で始まるものにしてください');
    }
    expect(linkView({ id: 1, label: 'x', ic: 'mail', url: 'HTTPS://Example.com/a' }).url).toBe('HTTPS://Example.com/a');
    expect(linkView({ id: 1, label: 'メール', ic: 'mail', url: '' }).missing).toBe('メール のURLが未設定です');
    expect(linkView({ id: 1, label: 'a', ic: 'x', url: 'https://a.example' }).url).toBe('https://a.example');
  });
  it('sanitize cuts overly long names and addresses (a crafted file)', () => {
    const r = linksData.sanitize({ items: [{ id: 1, label: 'あ'.repeat(100_000), ic: 'code', url: 'https://x.example/' + 'a'.repeat(9000) }] }, 0);
    expect(r?.items[0]?.label.length).toBe(100);
    expect(r?.items[0]?.url.length).toBe(2048);
  });
  it('sanitize keeps only valid items and image data URLs', () => {
    expect(linksData.sanitize({ items: [
      { id: 1, label: 'a', ic: 'code', url: '', img: 'javascript:alert(1)', z: 1 },
      { id: 2, label: 'b', ic: 'code', url: '', img: 'data:image/webp;base64,AA' },
      { id: 3, label: 3, ic: 'code', url: '' },
    ] }, 0)).toEqual({ items: [{ id: 1, label: 'a', ic: 'code', url: '' }, { id: 2, label: 'b', ic: 'code', url: '', img: 'data:image/webp;base64,AA' }] });
    expect(linksData.sanitize(null, 0)).toBeNull();
  });
  it('full-width input is read as ASCII; a mail address or a user name is not a link (review 2026-12-05 #22)', () => {
    expect(linkUrl('ｈｔｔｐｓ：／／example.com')).toEqual({ url: 'https://example.com', why: null });
    expect(linkUrl('ｅｘａｍｐｌｅ．ｃｏｍ')).toEqual({ url: 'https://example.com', why: null });
    expect(linkUrl('user@example.com')).toEqual({ url: null, why: 'mail' });
    expect(linkUrl('mailto:user@example.com')).toEqual({ url: null, why: 'mail' });
    expect(linkUrl('https://user@evil.example')).toEqual({ url: null, why: 'mail' });
    expect(linkView({ id: 1, label: '連絡', ic: 'link', url: 'user@example.com' }).missing).toContain('メールアドレス');
  });
  it('the settings field tells the same as opening (review 2026-12-08 #22)', () => {
    expect(linkFieldErr('')).toBeNull();
    expect(linkFieldErr('ｈｔｔｐｓ：／／ｅｘａｍｐｌｅ．ｃｏｍ/㈱?q=①')).toBeNull();
    expect(linkFieldErr('example.com/docs')).toBeNull();
    expect(linkFieldErr('javascript:alert(1)')).toContain('https://');
    expect(linkFieldErr('ftp://example.com')).toContain('https://');
    expect(linkFieldErr('user@example.com')).toContain('メールアドレス');
  });
  it('only the scheme and the host are read as ASCII; the path, query and fragment open as typed (review 2026-12-06 #22)', () => {
    expect(linkUrl('https://ja.wikipedia.org/wiki/㈱').url).toBe('https://ja.wikipedia.org/wiki/㈱');
    expect(linkUrl('https://example.com/ｶﾀｶﾅ').url).toBe('https://example.com/ｶﾀｶﾅ');
    expect(linkUrl('https://example.com/?q=①').url).toBe('https://example.com/?q=①');
    expect(linkUrl('https://example.com#①').url).toBe('https://example.com#①');
    expect(linkUrl('ｈｔｔｐｓ：／／ｅｘａｍｐｌｅ．ｃｏｍ／ｗｉｋｉ／㈱').url).toBe('https://example.com/ｗｉｋｉ／㈱');
    expect(linkUrl('ｅｘａｍｐｌｅ．ｃｏｍ？ｑ＝①').url).toBe('https://example.com?ｑ＝①');
    expect(linkUrl('　https://example.com/ａ　').url).toBe('https://example.com/ａ');
    expect(linkUrl('user＠example.com')).toEqual({ url: null, why: 'mail' });
    expect(linkUrl('ｊａｖａｓｃｒｉｐｔ：alert(1)')).toEqual({ url: null, why: 'scheme' });
  });
});
