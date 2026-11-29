/**
 * サイコロの出目（画面の一時状態。保存しない。`../shared/temp-state.ts`）. 置いた1個ごとに持つので、部品が作り直されても
 * （画面の移動・前面表示・一時利用）同じ配置なら最後の出目のまま。再読み込みで起動したときの出目（4）に戻る（プロトタイプと同じ）。
 */
import type { Dashboard } from '../../app/store/store';
import { tempState } from '../shared/temp-state';
import { DICE_FIRST, rollDie, sidesOf, type RandomWords } from './dice';

const faces = tempState<number>(() => DICE_FIRST);

export function diceOf(d: Dashboard, id: string): number {
  return faces.get(d, id);
}

/** 「サイコロを振る」: a new face for the placement's setting `sides`. */
export function rollDice(d: Dashboard, id: string, words?: RandomWords): number {
  const n = rollDie(sidesOf(d.cfgOf(id, 'sides')), words);
  faces.set(d, id, n);
  return n;
}

/** Stories and tests: put a face as is. */
export function setDice(d: Dashboard, id: string, n: number): void {
  faces.set(d, id, n);
}
