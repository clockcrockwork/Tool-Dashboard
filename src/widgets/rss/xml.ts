/**
 * フィードの読み方（P4d、docs/lgd/p4.md「P4d RSS」）. 中継（同梱の Worker）が返したフィードの中身（RSS 2.0・RSS 1.0（RDF）・
 * Atom）から、記事の題名・リンク・時刻だけを取り出す純粋な関数.
 *
 * - 依存を足さず、ブラウザでも単体テスト（node）でも同じ関数で読む（DOMParser を使わない）。XML として正しく読むのではなく、
 *   `<item>`・`<entry>` の中の決まった要素だけを拾う。長さは中継の上限（1MB）と、ここでの上限で抑える。
 * - 題名は HTML を解釈しない（タグを外して文字にする。画面では文字として出す）。リンクは http・https だけ（相対はフィードの
 *   URL から解決）。`javascript:` などは捨てる.
 */
import { NAME_DROP } from '../../app/store/validate';

/** 1つのフィードから読む記事の数. */
export const ITEMS_MAX = 30;
/** 読む中身の長さ（中継の上限と同じ 1MB）. 超えた分は読まない. */
export const XML_MAX = 1024 * 1024;
const TITLE_MAX = 200;

/**
 * タグを探すための小文字: ASCII だけ（タグ名は ASCII）. `toLowerCase()` は「İ」（U+0130）を2文字にするので、元の文字列と
 * 位置がずれる（レビュー 2026-12-17 #47）。長さを変えない.
 */
const asciiLower = (x: string): string => x.replace(/[A-Z]+/g, c => c.toLowerCase());
const URL_MAX = 2000;

export type LiveItem = Readonly<{ t: string; at: number | null; u: string | null }>;

const ENT: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** `&amp;`・`&#12354;`・`&#x3042;` を文字に（知らない名前はそのまま）. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,8});/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

/** 1つの要素から読む長さ（題名・リンク・時刻には十分。長い中身を何度もなめない）. */
const RAW_MAX = 4096;

/** CDATA の中身を文字として残す（`]]>` が無ければ残りを全部）. 前から1回なめるだけ. */
function unCdata(raw: string): string {
  let out = '';
  let i = 0;
  for (;;) {
    const a = raw.indexOf('<![CDATA[', i);
    if (a < 0) return out + raw.slice(i);
    const b = raw.indexOf(']]>', a + 9);
    const c = raw.slice(a + 9, b < 0 ? raw.length : b);
    out += raw.slice(i, a) + c.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    if (b < 0) return out;
    i = b + 3;
  }
}

/** An element's text: CDATA kept as text, entities decoded, tags removed, spaces collapsed. */
function textOf(raw: string): string {
  // `[^<>]*` は次の `<` で止まるので、閉じないタグが続いても前から1回なめるだけ.
  let s = unCdata(raw.slice(0, RAW_MAX)).replace(/<[^<>]*>/g, ' ');
  // 題名の中の HTML（エスケープされたものも）を文字にしてからタグを外す.
  s = decodeEntities(s).replace(/<[^<>]*>/g, ' ');
  // 制御文字・双方向の制御文字・幅の無い文字は落とす（題名はリンクの見た目になる。名前と同じ決まり、レビュー 2026-12-17 #47）.
  return s.replace(/\s+/g, ' ').replace(NAME_DROP, '').replace(/ {2,}/g, ' ').trim();
}

type Tag = Readonly<{ at: number; end: number; tag: string }>;

/**
 * `from` から先の最初の `<name …>`（`name` の後ろは空白・`>`・`/`）. `lower` は `s` を小文字にしたもの. 閉じる `>` が無ければ
 * null（残りは読まない）. 後戻りする正規表現を使わず、前へ進むだけ.
 */
function nextTag(s: string, lower: string, name: string, from: number): Tag | null {
  const open = '<' + name;
  for (let i = lower.indexOf(open, from); i >= 0; i = lower.indexOf(open, i + 1)) {
    const c = lower.charAt(i + open.length);
    if (c !== '>' && c !== '/' && !/\s/.test(c)) continue;
    const gt = s.indexOf('>', i + open.length);
    if (gt < 0) return null;
    return { at: i, end: gt + 1, tag: s.slice(i, gt + 1) };
  }
  return null;
}

/** The first `<name …>…</name>` in `block` (namespace prefixes such as `dc:` are part of `name`). */
function elem(block: string, lower: string, name: string): string | null {
  const t = nextTag(block, lower, name, 0);
  if (!t || t.tag.endsWith('/>')) return null;
  const close = lower.indexOf('</' + name, t.end);
  if (close < 0) return null;
  return block.slice(t.end, Math.min(close, t.end + RAW_MAX));
}

/** An attribute of a tag (the tag is at most one element's open tag). */
function attr(tag: string, name: string): string | null {
  const m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(tag.slice(0, RAW_MAX));
  return m ? decodeEntities(m[1] ?? m[2] ?? '') : null;
}

/** A link to open: http(s) only, relative links resolved against the feed's URL. */
export function linkOf(raw: string | null, base: string): string | null {
  const s = (raw ?? '').trim();
  if (!s || s.length > URL_MAX) return null;
  try {
    const u = new URL(s, base);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

/** RFC 822（RSS）・ISO 8601（Atom・dc:date）の時刻 → ms（読めなければ null）. */
export function timeOf(raw: string | null): number | null {
  const s = (raw ?? '').trim();
  if (!s || s.length > 64) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

/**
 * RSS の `<guid>` を記事のリンクに使うのは、`isPermaLink="false"` でなく、絶対の http(s) の URL のときだけ（ただの番号を
 * フィードの URL から解決して、無いページへのリンクを作らない、レビュー 2026-12-17 #47）.
 */
function guidLink(block: string, lower: string, base: string): string | null {
  const t = nextTag(block, lower, 'guid', 0);
  if (!t || (attr(t.tag, 'ispermalink') ?? '').trim().toLowerCase() === 'false') return null;
  const raw = textOf(elem(block, lower, 'guid') ?? '');
  return /^https?:\/\//i.test(raw) ? linkOf(raw, base) : null;
}

function atomLink(block: string, lower: string, base: string): string | null {
  for (let t = nextTag(block, lower, 'link', 0); t; t = nextTag(block, lower, 'link', t.end)) {
    const rel = (attr(t.tag, 'rel') ?? 'alternate').toLowerCase();
    if (rel !== 'alternate') continue;
    const u = linkOf(attr(t.tag, 'href'), base);
    if (u) return u;
  }
  return null;
}

/**
 * フィードの中身 → 記事（新しい順、最大 `ITEMS_MAX`）. フィードに見えない（`<rss`・`<feed`・`<rdf:RDF` が無い）ときは null.
 * `base` はフィードの URL（相対のリンクを解決する）.
 */
export function parseFeedXml(xml: string, base: string): LiveItem[] | null {
  const s = xml.length > XML_MAX ? xml.slice(0, XML_MAX) : xml;
  if (!/<(?:rss|feed|rdf:RDF)\b/i.test(s)) return null;
  const items: LiveItem[] = [];
  const lower = asciiLower(s);
  // 開きタグから次の閉じタグまでを1件にする（閉じタグが無ければそこで終わり。後戻りする正規表現で全体をなめ直さない）.
  let from = 0;
  // 次の `<item>`・`<entry>` の位置を覚えておき、越えたときだけ探し直す（片方が無いフィードで毎回最後までなめない）.
  let it: Tag | null | undefined;
  let en: Tag | null | undefined;
  for (;;) {
    if (it === undefined || (it && it.at < from)) it = nextTag(s, lower, 'item', from);
    if (en === undefined || (en && en.at < from)) en = nextTag(s, lower, 'entry', from);
    const m = it && (!en || it.at < en.at) ? it : en;
    if (!m) break;
    const isEntry = m === en;
    const name = isEntry ? 'entry' : 'item';
    const close = lower.indexOf('</' + name, m.end);
    if (close < 0) break;
    from = close;
    const block = s.slice(m.end, close);
    const bl = lower.slice(m.end, close);
    const t = textOf(elem(block, bl, 'title') ?? '').slice(0, TITLE_MAX);
    const rssLink = elem(block, bl, 'link');
    const u = isEntry ? atomLink(block, bl, base) : linkOf(rssLink === null ? null : textOf(rssLink), base) ?? guidLink(block, bl, base);
    const at = timeOf(elem(block, bl, 'pubdate') ?? elem(block, bl, 'published') ?? elem(block, bl, 'updated') ?? elem(block, bl, 'dc:date'));
    if (!t && !u) continue;
    items.push({ t: t || (u ?? ''), at, u });
    if (items.length >= ITEMS_MAX * 2) break;
  }
  // 時刻のあるものは新しい順（無いものはフィードの並びのまま後ろ）.
  const dated = items.filter(i => i.at !== null).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  return [...dated, ...items.filter(i => i.at === null)].slice(0, ITEMS_MAX);
}

/** 中身の文字コード: 応答の `charset`、無ければ XML 宣言の `encoding`、無ければ UTF-8. 知らない名前も UTF-8. */
export function charsetOf(contentType: string | null, head: string): string {
  const pick = (v: string | undefined): string | null => {
    const n = (v ?? '').trim().toLowerCase();
    if (!n) return null;
    try { return new TextDecoder(n).encoding; } catch { return null; }
  };
  return pick(/charset\s*=\s*"?([\w.:-]+)/i.exec(contentType ?? '')?.[1])
    ?? pick(/<\?xml[^>]*\sencoding\s*=\s*["']([\w.:-]+)["']/i.exec(head)?.[1])
    ?? 'utf-8';
}

/** 中継の応答の中身 → 文字（Shift_JIS・EUC-JP のフィードも読む）. */
export function decodeFeed(bytes: ArrayBuffer, contentType: string | null): string {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 256));
  return new TextDecoder(charsetOf(contentType, head)).decode(bytes);
}

/**
 * 記事の時刻 → 行の右の経過（見本と同じ書き方: 「5m」「2h」「昨日」「3日前」、1週間より前は「12/3」）. 時刻が無ければ空.
 * 日付は端末の時刻帯で数える.
 */
export function agoText(at: number | null, now: number): string {
  if (at === null) return '';
  const diff = Math.max(0, now - at);
  if (diff < 60_000) return '今';
  if (diff < 3_600_000) return String(Math.floor(diff / 60_000)) + 'm';
  if (diff < 86_400_000) return String(Math.floor(diff / 3_600_000)) + 'h';
  const day = (t: number): number => { const x = new Date(t); return Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 86_400_000; };
  const days = day(now) - day(at);
  if (days <= 1) return '昨日';
  if (days < 7) return String(days) + '日前';
  const x = new Date(at);
  return String(x.getMonth() + 1) + '/' + String(x.getDate());
}
