/** 単位換算の種類・入力・入れ替え（保存しない一時状態。配置ごと、再読み込みで「長さ 10 km」に戻る）. */
import type { Dashboard } from '../../app/store/store';
import { tempState } from '../shared/temp-state';
import { CV_INIT, type CvState } from './convert';

const cv = tempState<CvState>(() => CV_INIT);
export const cvOf = (d: Dashboard, id: string): CvState => cv.get(d, id);
export function cvUpdate(d: Dashboard, id: string, f: (s: CvState) => CvState): void {
  cv.set(d, id, f(cv.get(d, id)));
}
export const setCv = (d: Dashboard, id: string, s: CvState): void => { cvUpdate(d, id, () => s); };
