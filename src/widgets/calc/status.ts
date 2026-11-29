/**
 * 電卓の表示と式（保存しない。プロトタイプでも `calc` は保存のキー `PK()` に無い）. 配置ごとの一時状態で、部品が作り直されても
 * 同じ配置なら残り、再読み込みで 0 に戻る.
 */
import type { Dashboard } from '../../app/store/store';
import { tempState } from '../shared/temp-state';
import { CALC_INIT, calcPress, type CalcKey, type CalcState } from './calc';

const calcState = tempState<CalcState>(() => CALC_INIT);

export const calcOf = (d: Dashboard, id: string): CalcState => calcState.get(d, id);
/** Presses one key of a placement's calculator (the widget and tests use the same function). */
export function calcTap(d: Dashboard, id: string, k: CalcKey): void {
  calcState.set(d, id, calcPress(calcState.get(d, id), k));
}
/** Puts a placement's calculator in a state (stories, the display test). */
export const setCalc = (d: Dashboard, id: string, s: CalcState): void => { calcState.set(d, id, s); };
