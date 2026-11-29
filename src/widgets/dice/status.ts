/**
 * サイコロの出目（画面の一時状態。保存しない）. 置いた1個ごとに Dashboard ごとの表に持つので、部品が作り直されても
 * （画面の移動・前面表示・一時利用）同じ配置なら最後の出目のまま。再読み込みで起動したときの出目（4）に戻る（プロトタイプと同じ）。
 */
import { reactive } from 'vue';
import type { Dashboard } from '../../app/store/store';
import { DICE_FIRST, rollDie, sidesOf, type RandomWords } from './dice';

const faces = new WeakMap<Dashboard, Record<string, number>>();
function facesOf(d: Dashboard): Record<string, number> {
  let f = faces.get(d);
  if (!f) {
    f = reactive<Record<string, number>>({});
    faces.set(d, f);
  }
  return f;
}

export function diceOf(d: Dashboard, id: string): number {
  return facesOf(d)[id] ?? DICE_FIRST;
}

/** 「サイコロを振る」: a new face for the placement's setting `sides`. */
export function rollDice(d: Dashboard, id: string, words?: RandomWords): number {
  const n = rollDie(sidesOf(d.cfgOf(id, 'sides')), words);
  facesOf(d)[id] = n;
  return n;
}

/** Stories and tests: put a face as is. */
export function setDice(d: Dashboard, id: string, n: number): void {
  facesOf(d)[id] = n;
}
