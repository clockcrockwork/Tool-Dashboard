/**
 * メーターの「設定の保存先」（利用者の決定 2026-12-04 U7、レビュー #31）. ダッシュボードの設定と記録の主な保存先は localStorage
 * （ブラウザごとに約 5MB、`navigator.storage.estimate()` の quota の外）なので、「大きな記録」（IndexedDB など、estimate の値）とは
 * 別の行で出す。使用量はこのサイトの localStorage のキーと値の文字数の合計、全体は目安の 500 万文字（約 5MB）。
 * 保存先が受け取れなくなる（「容量がいっぱいで保存できません」）のは、こちらがいっぱいのとき。
 * 変化は知らせないので、表示されたときとタブが前面に戻ったときに読み直す（ストレージと同じ）。
 */
import type { Dashboard } from '../../app/store/store';
import { toPct, type Feed, type Gauge, type Reading } from '../shared/feed';

/** localStorage の目安の上限（文字数）. ブラウザの多くが 1 つのサイトに約 5MB（500 万文字前後）まで. */
export const SETTINGS_STORE_CHARS = 5_000_000;

export function settingsStoreFeed(d: Dashboard): Feed<Gauge> {
  const read = (): Promise<Reading<Gauge>> => {
    const pct = toPct(d.savedChars(), SETTINGS_STORE_CHARS);
    return Promise.resolve(pct === null ? { state: 'err' } : { state: 'ok', value: { pct }, note: '設定と記録の保存先（約5MB）のうち使用中' });
  };
  return {
    id: 'dashboard.settings-store',
    origin: 'device',
    read,
    watch: (cb) => {
      const fn = (): void => { if (document.visibilityState === 'visible') void read().then(cb); };
      document.addEventListener('visibilitychange', fn);
      return () => { document.removeEventListener('visibilitychange', fn); };
    },
  };
}
