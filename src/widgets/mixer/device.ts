/**
 * 環境音のブラウザの側（Web Audio）. テストと Storybook では `setMixDevice` で差し替える。
 * 音はその場で合成した簡易なノイズ（プロトタイプ `mixInit`: 2秒の白色・褐色ノイズをくり返し、フィルターで雨・波・風・ノイズにする）。
 * 作るのは「環境音を再生」を押したときだけ（ブラウザは操作なしに音を出せない）。
 */
import { mixGains } from './mixer';
import type { MixLevels } from './data';

export type MixEngine = Readonly<{
  /** Fades each sound to its level (0 while stopped). Stopped: the audio is suspended after the fade. */
  apply: (levels: MixLevels, on: boolean) => void;
  /** Resolves when the sound can be heard (rejects when the browser does not let it play). */
  resume: () => Promise<void>;
  /** Releases the audio (AudioContext.close). */
  close: () => void;
}>;

export type MixDevice = Readonly<{
  /** Builds the sounds (from 「環境音を再生」 only). Throws when this browser cannot play sound. */
  open: () => MixEngine;
}>;

type Ctx = AudioContext;

function audioContext(): Ctx {
  const w = window as Window & { webkitAudioContext?: new () => Ctx };
  const AC = (window.AudioContext as (new () => Ctx) | undefined) ?? w.webkitAudioContext;
  if (!AC) throw new Error('no audio');
  return new AC();
}

export const BROWSER_MIX: MixDevice = {
  open: () => {
    const ctx = audioContext();
    const n = 2 * ctx.sampleRate;
    const chain = (brown: boolean, type: BiquadFilterType, freq: number, q?: number): GainNode => {
      const buf = ctx.createBuffer(1, n, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < n; i++) {
        const w = Math.random() * 2 - 1;
        if (brown) { last = (last + 0.02 * w) / 1.02; data[i] = last * 3.5; } else data[i] = w;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      if (q) f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f);
      f.connect(g);
      g.connect(ctx.destination);
      src.start();
      return g;
    };
    const gains = [chain(false, 'highpass', 1800), chain(true, 'lowpass', 500), chain(false, 'bandpass', 380, 0.7), chain(false, 'lowpass', 9000)];
    let wantOn = false;
    let rest: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    return {
      apply: (levels, on) => {
        if (closed) return;
        wantOn = on;
        const v = mixGains(levels, on);
        gains.forEach((g, i) => { g.gain.setTargetAtTime(v[i] ?? 0, ctx.currentTime, 0.06); });
        if (rest !== undefined) clearTimeout(rest);
        rest = undefined;
        // Stopped: rest the audio after the fade (no sound and no work while stopped).
        if (!on) rest = setTimeout(() => { rest = undefined; if (!wantOn && !closed) void ctx.suspend().catch(() => undefined); }, 400);
      },
      resume: () => ctx.resume(),
      close: () => {
        if (closed) return;
        closed = true;
        if (rest !== undefined) clearTimeout(rest);
        void ctx.close().catch(() => undefined);
      },
    };
  },
};

let device: MixDevice = BROWSER_MIX;

export function mixDevice(): MixDevice {
  return device;
}
export function setMixDevice(dev: MixDevice): void {
  device = dev;
}
export function resetMixDevice(): void {
  device = BROWSER_MIX;
}
