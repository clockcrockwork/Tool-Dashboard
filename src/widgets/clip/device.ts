/**
 * クリップボードのブラウザの側（読む・書く）. テストと Storybook では `setClipDevice` で差し替える。
 * 読むのは「今の内容を保存」（とその許可のお願いの「クリップボードを使う」「もう一度」）からだけ、書くのは行を押したときだけ。
 */
export type ClipDevice = Readonly<{
  /** Rejects when it cannot be read (refused, or no clipboard here). */
  read: () => Promise<string>;
  /** Rejects when it cannot be written. */
  write: (t: string) => Promise<void>;
}>;

export const BROWSER_CLIP: ClipDevice = {
  read: async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) throw new Error('no clipboard');
    return await navigator.clipboard.readText();
  },
  write: async (t) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) throw new Error('no clipboard');
    await navigator.clipboard.writeText(t);
  },
};

let device: ClipDevice = BROWSER_CLIP;

export function clipDevice(): ClipDevice {
  return device;
}
export function setClipDevice(dev: ClipDevice): void {
  device = dev;
}
export function resetClipDevice(): void {
  device = BROWSER_CLIP;
}
