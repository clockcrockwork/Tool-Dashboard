/** 開いている環境（実装ガイド 7.2「使い始めの準備」）. 使い始めの案内（`store/sheets.ts`）と通知の出し方（`notify.ts`）が使う. */
export type EnvKind = 'pc' | 'ios' | 'android' | 'app';

export function detectEnv(): EnvKind {
  try {
    const mm = (q: string): boolean => !!window.matchMedia?.(q).matches;
    const nav = navigator as Navigator & { standalone?: boolean };
    if (mm('(display-mode: standalone)') || mm('(display-mode: window-controls-overlay)') || nav.standalone) return 'app';
    const ua = nav.userAgent || '';
    if (/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1)) return 'ios';
    if (mm('(pointer: coarse)')) return 'android';
  } catch { /* ignore */ }
  return 'pc';
}
