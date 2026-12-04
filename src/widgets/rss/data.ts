/**
 * RSS の記録 (区画 `w:<配置ID>` の data): 選んでいるフィードの名前（利用者の決定 2026-12-04 U4）.
 * プロトタイプは保存しない（再読み込みで最初のフィードに戻る）が、「設定したのに勝手に戻った」になるので保存する。設定（cfg）では
 * なく記録に置く: 設定パネルで決める値ではなく、ウィジェットの中の操作で変わる状態だから（設定以外の保存の例）。
 * 番号ではなく名前で持つので、P4 で購読するフィードの並びが変わっても同じフィードを指す。無くなった名前は最初のフィードにする。
 */
import type { WidgetDataDef } from '../../app/store/store';
import { isObj } from '../shared/guards';

export type RssData = { feed: string };

/** Longest feed name kept (a crafted file cannot store a long text here). */
const NAME_MAX = 80;

export const rssData: WidgetDataDef<RssData> = {
  version: 1,
  initial: () => ({ feed: '' }),
  sanitize: (raw) => {
    if (!isObj(raw)) return null;
    return { feed: typeof raw.feed === 'string' ? raw.feed.slice(0, NAME_MAX) : '' };
  },
};
