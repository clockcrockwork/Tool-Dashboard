/**
 * 利用者の環境が動きを許可しているか（仕様書 5章「動きは既定で止めておき、利用者の環境が動きを許可しているときだけ動かします」）.
 * `prefers-reduced-motion: reduce` のとき「動きを減らす」。CSS の動きは `@media (prefers-reduced-motion: no-preference)` の中だけに
 * 書いてあるので、ここは JavaScript で自動で動かすもの（スライドショーの自動再生）が使う。
 */
import { onScopeDispose, ref, type Ref } from 'vue';

const QUERY = '(prefers-reduced-motion: reduce)';

function query(): MediaQueryList | null {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;
  } catch {
    return null;
  }
}

/** Whether the environment asks for reduced motion now (false when it cannot tell). */
export function reducedMotion(): boolean {
  return !!query()?.matches;
}

/** Follows the setting while the component or effect scope lives (the listener is removed when it ends). */
export function useReducedMotion(): Readonly<Ref<boolean>> {
  const mq = query();
  const on = ref(!!mq?.matches);
  if (mq && typeof mq.addEventListener === 'function') {
    const fn = (e: MediaQueryListEvent): void => { on.value = e.matches; };
    mq.addEventListener('change', fn);
    onScopeDispose(() => { mq.removeEventListener('change', fn); });
  }
  return on;
}
