/**
 * 録音のブラウザの側（マイク・MediaRecorder・入力レベル・再生）. テストでは `setRecDevice` で差し替える.
 * マイクの許可の状態は共通の許可のお願い（`src/app/runtime/permission.ts`）が読む。
 * 録音した音声は object URL としてメモリにだけ置き、保存しない（実装ガイド 6章）。
 */
import { levelOf } from './recorder';

/** One recording in progress. */
export type RecHandle = Readonly<{
  /** Stops recording and releases the microphone; resolves with the audio (null when nothing was recorded). */
  stop: () => Promise<Blob | null>;
  /** Current input level 0–1 (0 when it cannot be read). */
  level: () => number;
}>;

/** A take being played. */
export type Playback = Readonly<{ stop: () => void }>;

/**
 * Why the microphone could not be opened (review 2026-12-04 #25): `denied` = not allowed (the request card says how to allow
 * it); `unavailable` = allowed or not asked, but there is no microphone or this browser cannot record its format.
 */
export class RecOpenError extends Error {
  readonly kind: 'denied' | 'unavailable';
  constructor(kind: 'denied' | 'unavailable') {
    super(kind);
    this.kind = kind;
  }
}

export type RecDevice = Readonly<{
  /**
   * Asks the browser for the microphone (only from 「マイクを使う」/「もう一度」) and starts recording. Rejects with
   * `RecOpenError` (anything else counts as `unavailable`); the microphone is never left open after a rejection.
   * `lost` is called once when the recording ends by itself (the microphone was unplugged, a Bluetooth headset went away, the
   * system turned it off); `stop` then gives what was recorded until then.
   * `muted` is called with true when the microphone is muted by the system or the device (the track stays, but gives
   * silence) and with false when that ends (review 2026-12-05 #25).
   */
  open: (lost?: () => void, muted?: (on: boolean) => void) => Promise<RecHandle>;
  /** Plays `url`; `ended` is called when it finishes by itself. Rejects when it cannot play. */
  play: (url: string, ended: () => void) => Promise<Playback>;
  url: (b: Blob) => string;
  revoke: (url: string) => void;
}>;

type AudioCtx = { createAnalyser: () => AnalyserNode; createMediaStreamSource: (s: MediaStream) => MediaStreamAudioSourceNode; close: () => Promise<void> };

function audioContext(): AudioCtx | null {
  try {
    const w = window as Window & { webkitAudioContext?: new () => AudioCtx };
    const AC = (window.AudioContext as (new () => AudioCtx) | undefined) ?? w.webkitAudioContext;
    return AC ? new AC() : null;
  } catch {
    return null;
  }
}

export const BROWSER_REC: RecDevice = {
  open: async (lost, muted) => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new RecOpenError('unavailable');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      throw new RecOpenError(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable');
    }
    const ac = audioContext();
    const release = (): void => {
      stream.getTracks().forEach((t) => { t.stop(); });
      try { void ac?.close(); } catch { /* closed */ }
    };
    let mr: MediaRecorder;
    try {
      mr = new MediaRecorder(stream);
    } catch {
      // The microphone is open but this browser cannot record it: close it at once (it stayed 「使用中」 before).
      release();
      throw new RecOpenError('unavailable');
    }
    const chunks: Blob[] = [];
    let an: AnalyserNode | null = null;
    let buf: Uint8Array<ArrayBuffer> | null = null;
    try {
      if (ac) {
        an = ac.createAnalyser();
        an.fftSize = 512;
        ac.createMediaStreamSource(stream).connect(an);
        buf = new Uint8Array(an.fftSize);
      }
    } catch { an = null; }
    mr.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
    // The recorder stops by itself when the microphone goes away: its stop event comes once, whoever stopped it.
    let asked = false;
    let done: (b: Blob | null) => void = () => {};
    const ended = new Promise<Blob | null>((r) => { done = r; });
    mr.onstop = () => {
      release();
      done(chunks.length ? new Blob(chunks, { type: mr.mimeType || 'audio/webm' }) : null);
      if (!asked) lost?.();
    };
    const halt = (): void => { try { if (mr.state !== 'inactive') mr.stop(); } catch { release(); done(null); } };
    mr.onerror = halt;
    for (const t of stream.getAudioTracks()) {
      t.addEventListener('ended', halt);
      t.addEventListener('mute', () => { muted?.(true); });
      t.addEventListener('unmute', () => { muted?.(false); });
    }
    try {
      mr.start();
    } catch {
      release();
      throw new RecOpenError('unavailable');
    }
    if (stream.getAudioTracks().some(t => t.muted)) queueMicrotask(() => { muted?.(true); });
    return {
      stop: () => {
        asked = true;
        halt();
        return ended;
      },
      level: () => {
        if (!an || !buf) return 0;
        an.getByteTimeDomainData(buf);
        return levelOf(buf);
      },
    };
  },
  play: async (url, ended) => {
    const au = new Audio(url);
    au.onended = ended;
    await au.play();
    return { stop: () => { try { au.pause(); } catch { /* gone */ } } };
  },
  url: b => URL.createObjectURL(b),
  revoke: (u) => { try { URL.revokeObjectURL(u); } catch { /* not ours */ } },
};

let device: RecDevice = BROWSER_REC;

export function recDevice(): RecDevice {
  return device;
}
/** Tests and stories: replace the browser side (before the Dashboard's first use). */
export function setRecDevice(dev: RecDevice): void {
  device = dev;
}
export function resetRecDevice(): void {
  device = BROWSER_REC;
}
