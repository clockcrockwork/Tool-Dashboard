/**
 * メニューとツールチップを最前面の層（popover の top layer）に出し、CSS anchor positioning で開いたボタンに付ける
 * （P3f-2、実装ガイド 9章「ツールチップ、メニュー: popover と CSS anchor positioning」）。
 *
 * どちらも Baseline の Widely available より新しい（popover は 2025-01 に Newly available、anchor positioning は 2026-01）。
 * 実装ガイドの「新しい機能は無くても使える飾りにだけ使う」に従い、使えるときだけ使う: 使えないブラウザでは今までどおり
 * `.dash` の中の重なり（z-index の層）に出し、位置は JS（`menuGeometry`・`tipFor`）で決める。
 *
 * - popover が使える: `popover="manual"` で最前面に出す（ダイアログより前、`.dash` の外の重なりの文脈に左右されない）。
 *   閉じ方（外を押す・Esc・Tab）は今までの仕組みのまま（`.mnuw` の受け皿、キー操作）。light dismiss は使わない
 *   （外を押したときに、その下のものまで押されてしまうため）。
 * - anchor positioning も使える: 位置を CSS で決める（`overrides.css` の `.mnu.anc`・`.tip.anc`）。開いたボタンに
 *   `data-anc-mn` / `data-anc-tip` を付けて `anchor-name` を与える。シートの中を動かしても付いてくる。
 *   属性にするのは、Vue がボタンの class を書き直しても消えないようにするため。
 */

export type TopMode = '' | 'top' | 'anc';

/** popover（`showPopover`）が使える。 */
export function canPopover(): boolean {
  return typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';
}

/** popover と CSS anchor positioning（はみ出したときの置き直し `position-try-fallbacks` まで）が使える。 */
export function canAnchor(): boolean {
  return canPopover() && typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
    && CSS.supports('anchor-name: --a') && CSS.supports('position-try-fallbacks: --a');
}

/** 出し方: anchor（ボタンに付ける）、top（最前面に出し、位置は JS）、''（今までどおり）。 */
export function topMode(anchored: boolean): TopMode {
  if (!canPopover()) return '';
  return anchored && canAnchor() ? 'anc' : 'top';
}

const ANC = { mn: 'data-anc-mn', tip: 'data-anc-tip' } as const;
const marked: Record<keyof typeof ANC, Element | null> = { mn: null, tip: null };

/** `el` を名前 `name` の anchor にする（前の要素からは外す）。null で外すだけ。 */
export function markAnchor(name: keyof typeof ANC, el: Element | null): void {
  const prev = marked[name];
  if (prev && prev !== el) prev.removeAttribute(ANC[name]);
  marked[name] = el;
  if (el) el.setAttribute(ANC[name], '');
}

/** popover を開く・閉じる（開いているかを見てから。使えないときは何もしない）。 */
export function showTop(el: HTMLElement | null, on: boolean): void {
  if (!el || !canPopover() || !el.hasAttribute('popover')) return;
  const open = el.matches(':popover-open');
  try {
    if (on && !open) el.showPopover();
    else if (!on && open) el.hidePopover();
  } catch { /* 文書から外れた・属性が外れたあと: 出さない */ }
}

/** 名前 `name` の anchor にしている要素（無ければ null）。 */
export function anchored(name: keyof typeof ANC): Element | null {
  return marked[name];
}

/**
 * `el` に付けて出している間、`el` が文書から外れるか描かれなくなったら（`v-if` で入れ替わる、`display:none` の中に入る）
 * `lost` を 1 回呼ぶ（レビュー 2026-12-14 #43: `anchor()` が無効になり、最前面の箱が画面の左上に飛んで出たままになった）。
 * 見回りはしない: DOM が変わったときだけ確かめる（何も起きなければ何もしない、idle.md）。
 * `:focus-within` だけで隠れる帯（短いメモ）は DOM が変わらないので見えないが、そこにはメニューを開くボタンが無く、
 * ツールチップはマウスが離れた扱い（pointerout）で消える（e2e/overlays.spec.ts で確認）。
 * 戻り値で見るのをやめる。
 */
export function watchAnchor(el: Element, lost: () => void): () => void {
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return () => undefined;
  const gone = (): boolean => !el.isConnected || el.getClientRects().length === 0;
  const check = (): void => { if (gone()) { stop(); lost(); } };
  const mo = new MutationObserver(check);
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
  function stop(): void { mo.disconnect(); }
  return stop;
}
