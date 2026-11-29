/**
 * 配置ごとの保存しない一時状態（README「保存しないもの」の「画面の一時状態」）. Dashboard ごとの WeakMap に配置 ID で持ち、
 * 部品が作り直されても（画面の移動・前面表示・一時利用）同じ配置なら残り、再読み込みで消える。区画・書き出しには出ない.
 * 電卓の表示と式、単位換算の種類と入力、パスワード生成の長さ・文字の種類・生成した文字列（プロトタイプでも保存のキー `PK()` に無い）.
 */
import { reactive } from 'vue';
import type { Dashboard } from '../../app/store/store';

export type TempState<T> = Readonly<{
  /** The state of a placement (`init()` until one is set; reading never writes). */
  get: (d: Dashboard, id: string) => T;
  set: (d: Dashboard, id: string, v: T) => void;
  /** Keeps the first value: sets `init()` once for a placement that has none (for a random first value). */
  ensure: (d: Dashboard, id: string) => T;
}>;

export function tempState<T>(init: () => T): TempState<T> {
  const maps = new WeakMap<Dashboard, Record<string, T>>();
  const of = (d: Dashboard): Record<string, T> => {
    let m = maps.get(d);
    if (!m) {
      m = reactive({}) as Record<string, T>;
      maps.set(d, m);
    }
    return m;
  };
  return {
    get: (d, id) => of(d)[id] ?? init(),
    set: (d, id, v) => { of(d)[id] = v; },
    ensure: (d, id) => {
      const m = of(d);
      const v = m[id];
      if (v !== undefined) return v;
      const first = init();
      m[id] = first;
      return first;
    },
  };
}
