/**
 * 受け渡しの記録（区画 `w:share` の data）: 最後に選んだ送り先（プロトタイプ `shareTo`、実装ガイド 6章）。ほかのウィジェットの
 * 「別の端末へ送る」もこの送り先に送る（仕様書 9章）。送受信の一覧は大きくなるので区画に入れず、非同期の記録の保存先（`status.ts`）。
 * 入力中の文字（プロトタイプ `shareIn`）は保存しない。端末の一覧・この端末の名前・受け取り方は「端末をつなぐ」（全体）の持ち物。
 */
import type { WidgetDataDef } from '../../app/store/store';
import { isObj, isStr } from '../shared/guards';

export type ShareData = { to: string };

export const shareData: WidgetDataDef<ShareData> = {
  version: 1,
  initial: () => ({ to: 'all' }),
  sanitize: (raw) => {
    if (!isObj(raw)) return null;
    return { to: isStr(raw.to) && /^[\w-]{1,40}$/.test(raw.to) ? raw.to : 'all' };
  },
};
