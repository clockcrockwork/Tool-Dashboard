/**
 * 共有の受け口（Web Share Target、P4g）. Android などで、ほかのアプリの「共有」からこのダッシュボードを選ぶと、Service Worker
 * （`src/sw/sw.ts`）が題・文・URL と画像1枚を `lgd-share-in` に置き、ページを `?share-target=1` で開く。ここで読み、入れ先を選ぶ:
 * 「受け渡しで送る」（文・URL は入力欄に入れて受け渡しを開く。画像はそのまま送る）／「メモに入れる」／「キャンセル」。
 * どれを選んでも置いたものは消す。どこにも送らない（送るのは「受け渡しで送る」を押したときだけ）。
 */
import type { Dashboard } from '../../app/store/store';
import { appendToMemo } from '../memo/append';
import { draft, openShare, sendImage, SHARE_ID } from './status';

export type SharedIn = { title: string; text: string; url: string; name: string; img: Blob | null };
export interface SharedInSource {
  /** Reads what the Service Worker kept, and removes it. Null when nothing is there. */
  take(): Promise<SharedIn | null>;
}

export const SHARE_IN_CACHE = 'lgd-share-in';
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

/** What the Service Worker kept (Cache Storage, beside the page). */
export function cacheSharedIn(caches: CacheStorage, base: string): SharedInSource {
  const at = (k: string): string => new URL('__share-in/' + k, base).href;
  return {
    async take() {
      try {
        const c = await caches.open(SHARE_IN_CACHE);
        const meta = await c.match(at('meta'));
        if (!meta) return null;
        const j = await meta.json() as Record<string, unknown>;
        const imgRes = j.img === true ? await c.match(at('img')) : undefined;
        const img = imgRes ? await imgRes.blob() : null;
        await caches.delete(SHARE_IN_CACHE);
        return { title: str(j.title, 4000), text: str(j.text, 4000), url: str(j.url, 4000), name: str(j.name, 120), img };
      } catch { return null; }
    },
  };
}

/** The text of a shared item: the URL, else the text (with the title above it when both differ). Some apps put the URL in `text`. */
export function sharedText(x: SharedIn): string {
  const parts = [x.title, x.text, x.url].map(s => s.trim()).filter(Boolean);
  const uniq = parts.filter((s, i) => parts.indexOf(s) === i && !parts.some((o, j) => j !== i && o.length > s.length && o.includes(s)));
  return uniq.join('\n');
}

export const SHARED_IN_WARN = 'ほかのアプリの「共有」から自分で送ったものでなければ、キャンセルしてください。';

/** Asks where the shared item goes. */
export function offerSharedIn(d: Dashboard, x: SharedIn): void {
  const text = sharedText(x);
  const img = x.img;
  if (!text && !img) { d.toast('共有されたものを読めませんでした', 'warn'); return; }
  const what = img ? '画像「' + (x.name || '共有された画像') + '」' : '「' + (text.length > 40 ? text.slice(0, 40) + '…' : text) + '」';
  d.confirm({
    title: '共有されたものをどこに入れますか？',
    // Any page can make this POST (a form to ./share-target), not only the share sheet; the Service Worker cannot tell them
    // apart (the Sec-Fetch-* headers are added after it). So the question says where it should have come from (review 2026-12-22).
    msg: what + 'を、自分の別の端末へ送るか、メモの末尾に入れます。' + SHARED_IN_WARN,
    two: true, okLabel: '受け渡しで送る',
    ...(img && !text ? {} : { alt: { label: 'メモに入れる', fn: () => { appendToMemo(d, text); } } }),
    onOk: () => {
      if (img) { void sendImage(d, SHARE_ID, new File([img], x.name || 'image', { type: img.type })); return; }
      draft.set(d, SHARE_ID, text);
      openShare(d, SHARE_ID);
    },
  });
}

/** At start: opened from the share sheet (`?share-target=1`), read what was kept (`src`; the app: `cacheSharedIn`), remove the query, then ask. */
export async function takeSharedIn(d: Dashboard, loc: Pick<Location, 'search' | 'pathname' | 'hash'>, hist: Pick<History, 'replaceState'>, src: SharedInSource | null): Promise<boolean> {
  const q = new URLSearchParams(loc.search);
  if (q.get('share-target') !== '1') return false;
  q.delete('share-target');
  const rest = q.toString();
  try { hist.replaceState(null, '', loc.pathname + (rest ? '?' + rest : '') + loc.hash); } catch { /* keep the address */ }
  const x = src ? await src.take() : null;
  if (!x) { d.toast('共有されたものを読めませんでした', 'warn'); return true; }
  offerSharedIn(d, x);
  return true;
}
