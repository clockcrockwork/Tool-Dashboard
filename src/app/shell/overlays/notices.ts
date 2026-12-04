/**
 * 1×1 で入りきらない知らせ (仕様書 3章「ウィジェット内の知らせ」最後の行).
 * A small widget whose permission card (`.pmw .perm`) or empty/error message (`.sto .stm`) does not fit
 * keeps it faded and announces it as a toast headed by the widget name: once while the state lasts,
 * again when the widget is tapped. Ported from `ntOf` / `ntScan` / `ntToast` (Main.dc.html).
 * Nothing is announced for a widget hidden by 「人前では隠す」 (`.veil`, review #6).
 */
import type { Dashboard } from '../../store/store';
import type { ToastKind } from '../../store/types';

/** 変化のあと見るまでの待ち（プロトタイプの見回りの間隔より短く、一瞬だけの状態は拾わない）. */
export const SCAN_DELAY_MS = 300;

export type WidgetNotice = { key: string; text: string; btn: HTMLElement | null; kind: ToastKind };

export function noticeOf(w: HTMLElement, edit: boolean): WidgetNotice | null {
  // 人前では隠すが優先 (仕様書 3章): a hidden widget tells nothing about its content, not even in a toast.
  if (edit || w.classList.contains('veil')) return null;
  const pm = w.querySelector(':scope>.pmw .perm');
  const sm = w.classList.contains('s-err') || w.classList.contains('s-empty') ? w.querySelector('.sto .stm') : null;
  if (!pm && !sm) return null;
  const r = w.getBoundingClientRect();
  // width 0: not rendered (off / hidden); the prototype let those through.
  if (!r.width || r.width > 240 || r.height > 200 || r.right < 0 || r.left > window.innerWidth || r.bottom < 0 || r.top > window.innerHeight) return null;
  const h = w.querySelector(':scope>h2');
  const t = (pm ? pm.querySelector('b') : sm?.querySelector('p'))?.textContent ?? '';
  const btn = (pm ? pm.querySelector<HTMLElement>('.chip.pri') : sm?.querySelector<HTMLElement>('.chip')) ?? null;
  const bad = pm ? pm.classList.contains('warnx') : w.classList.contains('s-err');
  return { key: (w.dataset.w ?? '') + '|' + t, text: (h ? (h.textContent ?? '') + '：' : '') + t, btn, kind: bad ? 'warn' : 'info' };
}

export function noticeToast(d: Dashboard, n: WidgetNotice): void {
  const b = n.btn;
  d.toast(n.text, n.kind, b ? { label: b.textContent?.trim() ?? '', fn: () => { b.click(); } } : null);
}

/**
 * Starts the scan and the tap-to-repeat listener. Returns the cleanup.
 * プロトタイプは 1.2 秒ごとに見回っていた。ここでは**変わったときだけ**見る（#30 何も起きなければ何もしない）:
 * ウィジェットの class・style・子要素が変わった（状態・許可のカード・画面の切り替え）、画面の大きさが変わった、タブが前面に戻った、
 * 縦・横にスクロールした（位置だけが変わり class も子要素も変わらないので。passive、まとめて1回。レビュー 2026-12-04 #32）。
 * 続けて起きた変化は 1 回にまとめ、少し待ってから見る（一瞬だけの状態で知らせない）。時計の数字のような文字の変化では見ない。
 */
export function watchNotices(root: HTMLElement, d: Dashboard): () => void {
  let seen = new Set<string>();
  const scan = (): void => {
    if (document.hidden) return;
    const now = new Set<string>();
    root.querySelectorAll<HTMLElement>('.w').forEach((w) => {
      const n = noticeOf(w, d.ui.edit);
      if (!n) return;
      now.add(n.key);
      if (!seen.has(n.key)) noticeToast(d, n);
    });
    seen = now;
  };
  let t: ReturnType<typeof setTimeout> | null = null;
  const later = (): void => {
    if (t !== null) return;
    t = setTimeout(() => { t = null; scan(); }, SCAN_DELAY_MS);
  };
  // 文字だけの入れ替え（時計の秒など。Vue は1つの文字の子を丸ごと替える）では見ない
  const elementChange = (m: MutationRecord): boolean => m.type === 'attributes' || [...m.addedNodes, ...m.removedNodes].some(n => n.nodeType === Node.ELEMENT_NODE);
  const mo = new MutationObserver((list) => { if (list.some(elementChange)) later(); });
  mo.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
  const onVis = (): void => { if (!document.hidden) later(); };
  window.addEventListener('resize', later);
  document.addEventListener('visibilitychange', onVis);
  // Any scroll inside the dashboard (the board's pages, a scrolling screen) or of the page; `scroll` does not bubble.
  const scrollOpts: AddEventListenerOptions = { capture: true, passive: true };
  document.addEventListener('scroll', later, scrollOpts);
  later();
  const click = (e: MouseEvent): void => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    const w = t.closest<HTMLElement>('.w');
    if (!w || !root.contains(w) || t.closest('button,a,input,textarea,select,[role=button]')) return;
    const n = noticeOf(w, d.ui.edit);
    if (n) noticeToast(d, n);
  };
  document.addEventListener('click', click);
  return () => {
    mo.disconnect();
    if (t !== null) clearTimeout(t);
    window.removeEventListener('resize', later);
    document.removeEventListener('visibilitychange', onVis);
    document.removeEventListener('scroll', later, scrollOpts);
    document.removeEventListener('click', click);
  };
}
