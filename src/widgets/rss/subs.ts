/**
 * 購読するフィードと中継（P4d、docs/lgd/p4.md「P4d RSS」）. 記録の `subs`（設定シートで1行に1つ）と、設定「中継の URL」.
 *
 * - フィードの URL は http・https で、ホストがあり、利用者名・パスワードの無いもの。送るのは中継だけ（中継がフィードを取る）。
 * - 中継の URL は天気の取得先と同じ決まり（https。http はこの端末で立てた中継 localhost だけ）。登録の `dest`（人から受け取った
 *   データの中継の URL は読み込まない）.
 */
import type { Dashboard } from '../../app/store/store';
import { apiUrlOk } from '../weather/forecast';
import { SUB_NAME_MAX, SUB_URL_MAX, SUBS_MAX, type RssData, type RssSub } from './data';

export { SUBS_MAX };

/** 中継の URL として使えるか（天気の取得先と同じ: https、http は localhost だけ、利用者名・パスワード無し）. */
export const relayUrlOk = (raw: unknown): boolean => typeof raw === 'string' && raw.trim() !== '' && raw.length <= 500 && apiUrlOk(raw.trim());

/** フィードの URL として使えるか. */
export function feedUrlOk(raw: string): boolean {
  const s = raw.trim();
  if (!s || s.length > SUB_URL_MAX) return false;
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !!u.hostname && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** 中継に1つのフィードを頼む URL: `<中継>/feed?url=<フィードの URL>`（中継の URL の道の後ろに `/feed`）. */
export function relayFeedUrl(relay: string, feed: string): string {
  const u = new URL(relay.trim());
  u.pathname = u.pathname.replace(/\/+$/, '') + '/feed';
  u.search = '';
  u.hash = '';
  u.searchParams.set('url', feed.trim());
  return u.toString();
}

/** 中継の応答に出るホスト名（設定の補足・理由の文に出す）. */
export function hostOf(raw: string): string {
  try { return new URL(raw.trim()).host; } catch { return ''; }
}

export type LiveSub = Readonly<{ name: string; url: string }>;

/**
 * 取りに行くフィード: URL の使えるものだけ、名前が無ければホスト名、同じ名前は「 2」「 3」を付けて分ける（切替のチップと
 * 選んだフィードの記録は名前で指す）.
 */
export function liveSubs(subs: readonly RssSub[]): LiveSub[] {
  const seen = new Map<string, number>();
  const out: LiveSub[] = [];
  for (const s of subs) {
    if (!feedUrlOk(s.url)) continue;
    const base = s.name.replace(/\s+/g, ' ').trim().slice(0, SUB_NAME_MAX) || hostOf(s.url).replace(/^www\./, '');
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.push({ name: n === 1 ? base : base + ' ' + String(n), url: s.url.trim() });
  }
  return out;
}

export const subsOf = (d: Dashboard, id: string): RssSub[] => d.dataOf<RssData | undefined>(id)?.subs ?? [];

function setSubs(d: Dashboard, id: string, subs: RssSub[]): void {
  const cur = d.dataOf<RssData | undefined>(id);
  d.setData<RssData>(id, { feed: cur?.feed ?? '', subs });
}

/** 行を1つ足す（`SUBS_MAX` まで）. 足した行の id を返す（足せなければ null）. */
export function addSub(d: Dashboard, id: string): number | null {
  const cur = subsOf(d, id);
  if (cur.length >= SUBS_MAX) return null;
  const nid = Math.max(d.now(), ...cur.map(s => s.id + 1));
  setSubs(d, id, [...cur, { id: nid, name: '', url: '' }]);
  return nid;
}

export function patchSub(d: Dashboard, id: string, subId: number, patch: Partial<Pick<RssSub, 'name' | 'url'>>): void {
  setSubs(d, id, subsOf(d, id).map(s => (s.id === subId ? {
    ...s,
    ...(patch.name !== undefined ? { name: patch.name.slice(0, SUB_NAME_MAX) } : {}),
    ...(patch.url !== undefined ? { url: patch.url.slice(0, SUB_URL_MAX) } : {}),
  } : s)));
}

export function removeSub(d: Dashboard, id: string, subId: number): void {
  setSubs(d, id, subsOf(d, id).filter(s => s.id !== subId));
}
