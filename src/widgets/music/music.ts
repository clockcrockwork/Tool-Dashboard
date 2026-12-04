/**
 * ミュージックの計算 (prototype `playing`, `pos`, `playD`, `musicPct`, `musicCur`, `musicDur`, `togglePlay`, `musicPrev`,
 * `musicNext` in `xVals()`, and `pos + 1` each second in `tick()`). **音を出さない見本**（実装ガイド 付録「音楽プレイヤーは音を
 * 出しません」）: 曲は「Track 01 / Artist」の1曲（3:34）で、再生中は位置が進み、終わりまで行くと頭に戻って続く。
 * 位置は始めた時刻から計算する（1秒ごとに数えない）。再生中かどうか・位置は保存しない（実装ガイド 6章。status.ts の runtime）。
 */
import { mmss } from '../shared/time';

/** 曲の長さ（秒）. */
export const TRACK_LEN = 214;
export const TRACK = { title: 'Track 01', artist: 'Artist' } as const;

/**
 * 実行状態（runtime、保存しない）: `on` 再生中（実行中の一覧 `active()` に入る）, `pos` 位置（秒。再生中は `at` の時点の位置）,
 * `at` 再生を始めた・位置を変えた時刻.
 */
export type MusicRun = Readonly<{ on: boolean; pos: number; at: number }>;

/** 起動したときは止まっていて 1:12（プロトタイプ `D()` の `playing: false, pos: 72`）. */
export const MUSIC_IDLE: MusicRun = { on: false, pos: 72, at: 0 };

/** The position now in whole seconds, 0 … 213 (wraps around and keeps playing, prototype `(pos + 1) % 214`). */
export function musicPos(r: MusicRun, now: number): number {
  const p = r.on ? r.pos + Math.floor(Math.max(0, now - r.at) / 1000) : r.pos;
  return ((Math.floor(p) % TRACK_LEN) + TRACK_LEN) % TRACK_LEN;
}

/** 再生・一時停止. */
export function togglePlay(r: MusicRun, now: number): MusicRun {
  return r.on ? { on: false, pos: musicPos(r, now), at: now } : { on: true, pos: musicPos(r, now), at: now };
}

/** 前の曲・次の曲: one sample track, so back to its start (prototype `pos: 0`); playing goes on. */
export function toStart(r: MusicRun, now: number): MusicRun {
  return { on: r.on, pos: 0, at: now };
}

export type MusicView = { pct: string; cur: string; dur: string; d: string };

export function musicView(r: MusicRun, now: number): MusicView {
  const p = musicPos(r, now);
  return {
    pct: String(p / TRACK_LEN * 100) + '%',
    cur: mmss(p),
    dur: mmss(TRACK_LEN),
    d: r.on ? 'M8 5v14M16 5v14' : 'M8 5.5v13l11-6.5z',
  };
}
