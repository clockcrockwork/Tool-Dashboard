/**
 * RSS の記録 (区画 `w:<配置ID>` の data): 選んでいるフィードの名前（利用者の決定 2026-12-04 U4）と、購読するフィード（P4d）.
 * プロトタイプは保存しない（再読み込みで最初のフィードに戻る）が、「設定したのに勝手に戻った」になるので保存する。設定（cfg）では
 * なく記録に置く: 設定パネルで決める値ではなく、ウィジェットの中の操作で変わる状態だから（設定以外の保存の例）。
 * 番号ではなく名前で持つので、購読するフィードの並びが変わっても同じフィードを指す。無くなった名前は最初のフィードにする。
 *
 * 購読するフィード `subs`（P4d、利用者の決定 2026-12-17: 設定で1行に1つ、行を足せる。数は仮に10まで）: クイックリンクの項目と
 * 同じく、設定シートで編集する記録（書き出し・読み込みに入る）。中継の URL は設定（`dest`、読み込みでは取らない）なので、
 * 人から受け取ったフィードの一覧は、自分で入れた中継を通してだけ取る.
 */
import type { WidgetDataDef } from '../../app/store/store';
import { isObj } from '../shared/guards';

export type RssSub = { id: number; name: string; url: string };
export type RssData = { feed: string; subs?: RssSub[] };

/** Longest feed name kept (a crafted file cannot store a long text here). */
const NAME_MAX = 80;
/** 購読できるフィードの数（仮、利用者の決定 2026-12-17）. */
export const SUBS_MAX = 10;
/** フィードの名前（切替のチップに出る）の長さ. */
export const SUB_NAME_MAX = 20;
/** フィードの URL の長さ. */
export const SUB_URL_MAX = 500;

function cleanSubs(raw: unknown): RssSub[] {
  if (!Array.isArray(raw)) return [];
  const out: RssSub[] = [];
  const ids = new Set<number>();
  for (const x of raw.slice(0, SUBS_MAX)) {
    if (!isObj(x) || typeof x.id !== 'number' || !Number.isFinite(x.id) || ids.has(x.id)) continue;
    ids.add(x.id);
    out.push({
      id: x.id,
      name: typeof x.name === 'string' ? x.name.slice(0, SUB_NAME_MAX) : '',
      url: typeof x.url === 'string' ? x.url.slice(0, SUB_URL_MAX) : '',
    });
  }
  return out;
}

export const rssData: WidgetDataDef<RssData> = {
  version: 1,
  initial: () => ({ feed: '' }),
  sanitize: (raw) => {
    if (!isObj(raw)) return null;
    const feed = typeof raw.feed === 'string' ? raw.feed.slice(0, NAME_MAX) : '';
    return 'subs' in raw ? { feed, subs: cleanSubs(raw.subs) } : { feed };
  },
};
