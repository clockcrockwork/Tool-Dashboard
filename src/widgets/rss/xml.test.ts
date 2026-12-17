/**
 * フィードの読み方（P4d）: RSS 2.0・RSS 1.0（RDF）・Atom、CDATA・文字参照、リンク（相対・javascript:）、時刻と並び、
 * 閉じていないタグ、文字コード、経過の書き方.
 */
import { describe, expect, it } from 'vitest';
import { agoText, charsetOf, decodeEntities, decodeFeed, ITEMS_MAX, linkOf, parseFeedXml, timeOf } from './xml';

const BASE = 'https://blog.example.com/feed.xml';

describe('parseFeedXml', () => {
  it('RSS 2.0: 題名・リンク・pubDate、新しい順', () => {
    const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>ブログ</title><link>https://blog.example.com/</link>
      <item><title>古い記事</title><link>https://blog.example.com/a</link><pubDate>Mon, 14 Dec 2026 09:00:00 GMT</pubDate></item>
      <item><title>新しい記事</title><link>https://blog.example.com/b</link><pubDate>Wed, 16 Dec 2026 09:00:00 GMT</pubDate></item>
    </channel></rss>`;
    expect(parseFeedXml(xml, BASE)).toEqual([
      { t: '新しい記事', u: 'https://blog.example.com/b', at: Date.UTC(2026, 11, 16, 9) },
      { t: '古い記事', u: 'https://blog.example.com/a', at: Date.UTC(2026, 11, 14, 9) },
    ]);
  });

  it('Atom: rel=alternate の href（無指定も alternate）、published・updated', () => {
    const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><title>t</title>
      <entry><title type="html">A &lt;b&gt;太字&lt;/b&gt;</title><link rel="self" href="https://x.example/self"/>
        <link rel="alternate" type="text/html" href="/posts/1"/><published>2026-12-15T10:00:00Z</published></entry>
      <entry><title>B</title><link href='https://x.example/2'/><updated>2026-12-16T10:00:00+09:00</updated></entry>
    </feed>`;
    expect(parseFeedXml(xml, BASE)).toEqual([
      { t: 'B', u: 'https://x.example/2', at: Date.UTC(2026, 11, 16, 1) },
      { t: 'A 太字', u: 'https://blog.example.com/posts/1', at: Date.UTC(2026, 11, 15, 10) },
    ]);
  });

  it('RSS 1.0（RDF）: dc:date', () => {
    const xml = `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/">
      <item rdf:about="https://r.example/1"><title>RDF の記事</title><link>https://r.example/1</link><dc:date>2026-12-16T00:00:00Z</dc:date></item>
    </rdf:RDF>`;
    expect(parseFeedXml(xml, BASE)).toEqual([{ t: 'RDF の記事', u: 'https://r.example/1', at: Date.UTC(2026, 11, 16) }]);
  });

  it('CDATA の中は文字（タグは外し、HTML として読まない）・文字参照・空白をまとめる', () => {
    const xml = `<rss><channel><item><title><![CDATA[ <script>x</script> &amp; 1 < 2 ]]></title><link>https://a.example/</link></item>
      <item><title>&#12354;&#x3044; &quot;う&quot;
        え</title><link>https://a.example/2</link></item></channel></rss>`;
    expect(parseFeedXml(xml, BASE)?.map(i => i.t)).toEqual(['x &amp; 1 < 2', 'あい "う" え']);
  });

  it('リンク: 相対はフィードから解決、javascript: やパスワード付きは捨てる。link が無ければ guid', () => {
    const xml = `<rss><channel>
      <item><title>相対</title><link>../p/1</link></item>
      <item><title>危険</title><link>javascript:alert(1)</link></item>
      <item><title>guid</title><guid isPermaLink="true">https://g.example/9</guid></item>
      <item><title>利用者名</title><link>https://u:p@a.example/</link></item>
    </channel></rss>`;
    expect(parseFeedXml(xml, BASE)?.map(i => i.u)).toEqual(['https://blog.example.com/p/1', null, 'https://g.example/9', null]);
  });

  it('時刻の無い記事はフィードの並びのまま後ろ。題名もリンクも無い記事は出さない。題名が無ければ URL', () => {
    const xml = `<rss><channel>
      <item><title>無し1</title></item>
      <item><title>有り</title><pubDate>2026-12-01T00:00:00Z</pubDate></item>
      <item><description>本文だけ</description></item>
      <item><link>https://only.example/x</link></item>
      <item><title>無し2</title><pubDate>読めない</pubDate></item>
    </channel></rss>`;
    expect(parseFeedXml(xml, BASE)?.map(i => i.t)).toEqual(['有り', '無し1', 'https://only.example/x', '無し2']);
  });

  it(`最大 ${String(ITEMS_MAX)} 件、題名は 200 文字まで`, () => {
    const items = Array.from({ length: 50 }, (_, i) => `<item><title>${'あ'.repeat(300)}${String(i)}</title></item>`).join('');
    const got = parseFeedXml(`<rss>${items}</rss>`, BASE);
    expect(got).toHaveLength(ITEMS_MAX);
    expect(got?.[0]?.t.length).toBe(200);
  });

  it('フィードでないもの（HTML）は null。記事が無ければ空', () => {
    expect(parseFeedXml('<!doctype html><html><body>x</body></html>', BASE)).toBeNull();
    expect(parseFeedXml('<rss><channel><title>空</title></channel></rss>', BASE)).toEqual([]);
  });

  it('閉じていないタグ: そこで読むのをやめる。長い壊れた中身でも時間がかからない', () => {
    expect(parseFeedXml('<rss><item><title>ok</title></item><item><title>閉じない', BASE)).toEqual([{ t: 'ok', u: null, at: null }]);
    const evil = '<rss><item>' + '<title<link<![CDATA[<a'.repeat(40_000) + '</item>' + '<item'.repeat(40_000);
    const t0 = performance.now();
    expect(parseFeedXml(evil, BASE)).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it('小文字にすると長さの変わる文字（トルコ語の İ）があっても位置がずれない（レビュー 2026-12-17 #47）', () => {
    const xml = '<rss><channel><title>İİİİİİİİİİ</title><item><title>Hello İstanbul</title><link>https://ok.example/a</link></item>'
      + '<item><title>二つ目</title><link>https://ok.example/b</link></item></channel></rss>';
    expect(parseFeedXml(xml, BASE)).toEqual([
      { t: 'Hello İstanbul', u: 'https://ok.example/a', at: null },
      { t: '二つ目', u: 'https://ok.example/b', at: null },
    ]);
  });

  it('guid をリンクに使うのは isPermaLink="false" でない絶対の URL のときだけ（レビュー 2026-12-17 #47）', () => {
    const xml = `<rss><channel>
      <item><title>番号</title><guid>12345</guid></item>
      <item><title>永続でない</title><guid isPermaLink="false">https://g.example/1</guid></item>
      <item><title>永続</title><guid isPermaLink='TRUE'>https://g.example/2</guid></item>
    </channel></rss>`;
    expect(parseFeedXml(xml, BASE)?.map(i => i.u)).toEqual([null, null, 'https://g.example/2']);
  });

  it('題名の制御文字・双方向の制御文字・幅の無い文字は落とす（レビュー 2026-12-17 #47）', () => {
    const xml = '<rss><item><title><b>e</b>&#8238;gpj.exe&#x200B;&#7;</title></item><item><title>A&#x2066;B</title></item></rss>';
    expect(parseFeedXml(xml, BASE)?.map(i => i.t)).toEqual(['e gpj.exe', 'AB']);
  });

  it('大文字のタグ名も読む', () => {
    expect(parseFeedXml('<RSS><ITEM><TITLE>大</TITLE><LINK>https://a.example/</LINK></ITEM></RSS>', BASE)).toEqual([{ t: '大', u: 'https://a.example/', at: null }]);
  });
});

describe('部品', () => {
  it('decodeEntities: 名前・10進・16進。知らない名前はそのまま、範囲外は消す', () => {
    expect(decodeEntities('&lt;&gt;&amp;&apos;&#65;&#x42;&unknown;&#0;&#xD800;')).toBe("<>&'AB&unknown;");
  });
  it('linkOf・timeOf', () => {
    expect(linkOf(' /a ', BASE)).toBe('https://blog.example.com/a');
    expect(linkOf('data:text/html,x', BASE)).toBeNull();
    expect(linkOf('https://a.example/' + 'x'.repeat(2000), BASE)).toBeNull();
    expect(linkOf(null, BASE)).toBeNull();
    expect(timeOf('Tue, 15 Dec 2026 00:00:00 +0900')).toBe(Date.UTC(2026, 11, 14, 15));
    expect(timeOf('x'.repeat(65))).toBeNull();
    expect(timeOf('')).toBeNull();
  });
  it('charsetOf: 応答の charset → XML 宣言 → UTF-8。知らない名前は使わない', () => {
    expect(charsetOf('application/xml; charset=Shift_JIS', '')).toBe('shift_jis');
    expect(charsetOf('text/xml', '<?xml version="1.0" encoding="EUC-JP"?>')).toBe('euc-jp');
    expect(charsetOf('text/xml; charset=nope', "<?xml version='1.0' encoding='nope2'?>")).toBe('utf-8');
    expect(charsetOf(null, '')).toBe('utf-8');
  });
  it('decodeFeed: Shift_JIS のフィードを読む', () => {
    // 「日本」の Shift_JIS は 93 FA 96 7B.
    const head = new TextEncoder().encode('<?xml version="1.0" encoding="Shift_JIS"?><rss><item><title>');
    const tail = new TextEncoder().encode('</title></item></rss>');
    const bytes = new Uint8Array([...head, 0x93, 0xfa, 0x96, 0x7b, ...tail]);
    const text = decodeFeed(bytes.buffer, 'application/xml');
    expect(parseFeedXml(text, BASE)?.[0]?.t).toBe('日本');
  });
  it('agoText: 今・分・時間・昨日・日前・月/日。時刻が無ければ空、未来は今', () => {
    const now = new Date(2026, 11, 17, 12, 0).getTime();
    expect(agoText(null, now)).toBe('');
    expect(agoText(now + 60_000, now)).toBe('今');
    expect(agoText(now - 30_000, now)).toBe('今');
    expect(agoText(now - 5 * 60_000, now)).toBe('5m');
    expect(agoText(now - 2 * 3_600_000, now)).toBe('2h');
    expect(agoText(new Date(2026, 11, 16, 9).getTime(), now)).toBe('昨日');
    expect(agoText(new Date(2026, 11, 14, 9).getTime(), now)).toBe('3日前');
    expect(agoText(new Date(2026, 11, 3, 9).getTime(), now)).toBe('12/3');
  });
});
