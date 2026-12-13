/** スクリプトを2つ置いたときのショートカット（P3e）: 1回押したら1つだけ動く。フォーカスのある方、無ければボードで先の方. */
import { describe, expect, it } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { keyOwner, listenKeys } from './status';

const ALT1 = { altKey: true, ctrlKey: false, metaKey: false, code: 'Digit1' };
const ALT7 = { ...ALT1, code: 'Digit7' };
/** An element inside the widget of placement `id` (what `closest('[data-wid]')` reads). */
const inside = (id: string | null): Element => ({ closest: () => (id === null ? null : { getAttribute: () => id }) }) as unknown as Element;

describe('keyOwner', () => {
  it('runs in the first script on the boards, in the focused one when the focus is inside one, never in one not shown', () => {
    const d = new Dashboard({ store: memoryStore(), dataDefs: {}, now: () => 1, setTimeout: () => 0 });
    const id2 = d.addInstance('script') ?? '';
    expect(keyOwner(d, ALT1, null)).toBeNull();
    listenKeys(d, 'script', true);
    listenKeys(d, id2, true);
    expect(keyOwner(d, ALT1, null)).toBe('script');
    expect(keyOwner(d, ALT1, inside(id2))).toBe(id2);
    expect(keyOwner(d, ALT1, inside('memo'))).toBe('script');
    expect(keyOwner(d, ALT7, null)).toBeNull();
    listenKeys(d, 'script', false);
    expect(keyOwner(d, ALT1, null)).toBe(id2);
  });
});
