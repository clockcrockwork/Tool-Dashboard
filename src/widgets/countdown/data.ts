/**
 * カウントダウンの記録 (区画 `w:<配置ID>` の data): 当日の知らせを出した日付（利用者の決定 2026-11-30「当日一回」）.
 * 日付・名前・「当日に通知」は設定（cfg）にあり、ここには持たない。知らせた日付だけを覚え、その日に Dashboard を開き直しても
 * 二度知らせない。空文字はまだ知らせていない。
 */
import type { WidgetDataDef } from '../../app/store/store';
import { isObj } from '../shared/guards';

export type CountdownData = { told: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const countdownData: WidgetDataDef<CountdownData> = {
  version: 1,
  initial: () => ({ told: '' }),
  sanitize: raw => {
    if (!isObj(raw)) return null;
    const t = raw.told;
    return { told: typeof t === 'string' && DAY.test(t) ? t : '' };
  },
};
