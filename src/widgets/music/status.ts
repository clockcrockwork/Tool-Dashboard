/**
 * ミュージックの実行状態と操作（保存しない）. 登録の `run: 'continuous'`（継続実行）: 「再生・一時停止」で始め、もう一度押すまで続く。
 *
 * - 実行状態（再生中か・位置・始めた時刻）は Dashboard の実行管理（`runtimeOf(d)`）に置いた1個ごとに持つ。部品ではないので、
 *   外す・置き場所の変更・画面の移動・前面表示・一時利用を閉じる・部品の unmount・人前では隠すで止まらない。再生中は `on: true` で、
 *   実行中の一覧（`active()`、新しい版の「再読み込み」の確認）に入る。
 * - 音を出さない見本なので、持つ資源（音の要素）は無い。位置は始めた時刻から計算し、決まった時刻にすることも無いので `Runner` は
 *   持たない。描き直しは表示中だけ（`useShownNow`、登録の `refresh`）。
 * - 配置が並びから消えたとき（読み込み・元に戻す）と実行管理を止めたときは、後始末（`onDispose`）で再生を止める。
 * - 再生中は実行中の表示（下部バーの上の「ミュージック　止める」、`Runtime.setActivity`、利用者の決定 2026-12-04 U5）に出す。
 *   閉じたあとも鳴っているものを、ボードを探さずに止められる。「止める」は一時停止.
 */
import type { Dashboard } from '../../app/store/store';
import { runtimeOf } from '../../app/runtime/runtime';
import { MUSIC_IDLE, toStart, togglePlay, type MusicRun } from './music';

const offs = new WeakMap<Dashboard, Map<string, () => void>>();

export function musicOf(d: Dashboard, id: string): MusicRun {
  return runtimeOf(d).state(id, MUSIC_IDLE);
}

function guard(d: Dashboard, id: string, on: boolean): void {
  let m = offs.get(d);
  if (!m) {
    m = new Map();
    offs.set(d, m);
  }
  const off = m.get(id);
  if (!on) {
    off?.();
    m.delete(id);
    return;
  }
  if (off) return;
  const own = m;
  own.set(id, runtimeOf(d).onDispose(id, () => {
    own.delete(id);
    const cur = musicOf(d, id);
    if (cur.on) runtimeOf(d).set(id, togglePlay(cur, d.now()));
  }));
}

/** Stories and tests: put a run state as is. */
export function setMusic(d: Dashboard, id: string, r: MusicRun): void {
  runtimeOf(d).set(id, r);
  guard(d, id, r.on);
  runtimeOf(d).setActivity(id, r.on ? { label: 'ミュージック', stop: () => { if (musicOf(d, id).on) musicToggle(d, id); } } : null);
}

/** 「再生・一時停止」 (prototype `togglePlay`). */
export function musicToggle(d: Dashboard, id: string): void {
  setMusic(d, id, togglePlay(musicOf(d, id), d.now()));
}

/** 「前の曲」「次の曲」 (prototype `musicPrev`, `musicNext`). */
export function musicRestart(d: Dashboard, id: string): void {
  setMusic(d, id, toStart(musicOf(d, id), d.now()));
}
