import type { Page } from '@playwright/test';

/**
 * A paired device in this browser (P4g, IndexedDB `lgd-share` as `src/widgets/share/net/store.ts` keeps it), for tests that need a
 * row in 端末をつなぐ (the unpair confirmation). Its key is made here and cannot be taken out; no relay is set, so nothing connects.
 * Reloads the page so the app reads it.
 */
export async function seedPeer(page: Page, name: string): Promise<void> {
  await page.evaluate(async (n) => {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const hex = (len: number): string => Array.from(crypto.getRandomValues(new Uint8Array(len)), b => b.toString(16).padStart(2, '0')).join('');
    await new Promise<void>((resolve, reject) => {
      const r = indexedDB.open('lgd-share', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('peers', { keyPath: 'id' }); };
      r.onerror = () => { reject(r.error ?? new Error('idb')); };
      r.onsuccess = () => {
        const tx = r.result.transaction('peers', 'readwrite');
        tx.objectStore('peers').put({ id: hex(16), n, type: 'phone', room: hex(32), key, at: Date.now(), last: Date.now() - 3600_000 });
        tx.oncomplete = () => { r.result.close(); resolve(); };
        tx.onerror = () => { reject(tx.error ?? new Error('idb')); };
      };
    });
  }, name);
  await page.reload();
}
