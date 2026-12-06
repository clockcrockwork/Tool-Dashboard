/**
 * トースト通知の発火ボタン (prototype `tInfo`, `tOk`, `tWarn` in `xVals()`). 共通のトースト（`d.toast`）を出すだけで、
 * 表示位置（設定 `pos`）と表示秒数（設定 `dur`）は共通のトーストの仕組みが読む。記録・実行状態は持たない（受動）。
 */
import type { ToastKind } from '../../app/store/types';

export type ToastFire = Readonly<{ label: string; text: string; kind: ToastKind; d: string }>;

/** The three buttons, in the prototype's order. */
export const TOAST_FIRES: readonly ToastFire[] = [
  { label: 'お知らせを通知', text: 'お知らせ 1件', kind: 'info', d: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5h4' },
  { label: '完了を通知', text: '保存しました', kind: 'ok', d: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM8 12.3l2.8 2.8L16 9.6' },
  { label: '警告を通知', text: '接続が不安定です', kind: 'warn', d: 'M12 4l9 16H3zM12 10v4.5M12 17.4v.2' },
];
