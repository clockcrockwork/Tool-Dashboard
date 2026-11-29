/**
 * クリップボードのブラウザの側（読む）. テストと Storybook では `setClipDevice` で差し替える。
 * 読むのは「今の内容を保存」（とその許可のお願いの「クリップボードを使う」「もう一度」）からだけ。
 * 書く（行を押したとき）はコピーの入口 `copyText`（`src/app/store/copy.ts`）を使う。
 */
export type ClipDevice = Readonly<{
  /** Rejects when it cannot be read (refused, or no clipboard here). */
  read: () => Promise<string>;
}>;

export const BROWSER_CLIP: ClipDevice = {
  read: async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) throw new Error('no clipboard');
    return await navigator.clipboard.readText();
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
