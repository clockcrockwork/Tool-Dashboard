/**
 * 環境音ミキサーの実行状態と操作. 登録の `run: 'continuous'`（継続実行）: 「環境音を再生」で始め、「環境音を停止」まで鳴り続ける。
 *
 * - 鳴っているか（`on`）は Dashboard の実行管理（`runtimeOf(d)`）に置いた1個ごとに持つ（保存しない。再読み込みで止まる）。
 *   鳴っている間は実行中の一覧（`active()`、新しい版の「再読み込み」の確認）に入る。
 * - 音（AudioContext とノイズの音源）は部品ではなくこのモジュール（Dashboard ごとの表）が持つので、外す・置き場所の変更・
 *   画面の移動・前面表示・一時利用を閉じる・部品の unmount・人前では隠すでは止まらない。止めるのは「環境音を停止」と、
 *   配置が並びから消えたとき（読み込み・元に戻す）・実行管理を止めたとき（Dashboard の終わり）の後始末（`onDispose`）だけで、
 *   後始末では AudioContext を閉じる。
 * - 音量（`levels`）は記録（data.ts）。鳴っている間に動かせばすぐ反映する。
 * - 決まった時刻にすることは無いので `Runner` は持たない。描き直しも無い。
 * - 鳴っている間は実行中の表示（下部バーの上の「環境音　止める」、`Runtime.setActivity`、利用者の決定 2026-12-04 U5）に出す.
 */
import type { Dashboard } from '../../app/store/store';
import { runtimeOf } from '../../app/runtime/runtime';
import { MIX_IDLE, setLevel, type MixRun } from './mixer';
import { mixDevice, type MixEngine } from './device';
import type { MixerData } from './data';

type Live = { eng: MixEngine | null; off: (() => void) | null };
const lives = new WeakMap<Dashboard, Map<string, Live>>();

function liveOf(d: Dashboard, id: string): Live {
  let m = lives.get(d);
  if (!m) {
    m = new Map();
    lives.set(d, m);
  }
  let l = m.get(id);
  if (!l) {
    l = { eng: null, off: null };
    m.set(id, l);
  }
  return l;
}

export function mixOf(d: Dashboard, id: string): MixRun {
  return runtimeOf(d).state(id, MIX_IDLE);
}
/** The run state and its entry in 実行中の表示 together. */
function setRun(d: Dashboard, id: string, r: MixRun): void {
  runtimeOf(d).set(id, r);
  runtimeOf(d).setActivity(id, r.on ? { label: '環境音', stop: () => { if (mixOf(d, id).on) mixToggle(d, id); } } : null);
}
export function mixLevels(d: Dashboard, id: string): MixerData['levels'] {
  return d.dataOf<MixerData>(id).levels;
}

/** The audio is released after the placement leaves the order or the runtime stops (at most once). */
function guard(d: Dashboard, id: string, l: Live): void {
  if (l.off) return;
  l.off = runtimeOf(d).onDispose(id, () => {
    l.off = null;
    l.eng?.close();
    l.eng = null;
    if (mixOf(d, id).on) setRun(d, id, MIX_IDLE);
  });
}

const cannot = (d: Dashboard): void => { d.toast('この環境では音を再生できません', 'warn'); };

/** 「環境音を再生」「環境音を停止」 (prototype `mixToggle`). */
export function mixToggle(d: Dashboard, id: string): void {
  const l = liveOf(d, id);
  if (mixOf(d, id).on) {
    l.eng?.apply(mixLevels(d, id), false);
    setRun(d, id, MIX_IDLE);
    return;
  }
  try {
    l.eng ??= mixDevice().open();
  } catch {
    cannot(d);
    return;
  }
  const eng = l.eng;
  guard(d, id, l);
  setRun(d, id, { on: true });
  eng.apply(mixLevels(d, id), true);
  eng.resume().catch(() => {
    if (l.eng !== eng || !mixOf(d, id).on) return;
    eng.apply(mixLevels(d, id), false);
    setRun(d, id, MIX_IDLE);
    cannot(d);
  });
}

/** A slider (prototype `fd.set`): saves the volume and applies it at once while playing. */
export function setMixLevel(d: Dashboard, id: string, i: number, v: unknown): void {
  const levels = setLevel(mixLevels(d, id), i, v);
  d.setData<MixerData>(id, { levels });
  liveOf(d, id).eng?.apply(levels, mixOf(d, id).on);
}

/** Stories and tests: put a run state as is (no sound). */
export function setMixRun(d: Dashboard, id: string, r: MixRun): void {
  setRun(d, id, r);
}
