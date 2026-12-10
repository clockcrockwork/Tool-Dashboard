import type { InjectionKey } from 'vue';

/**
 * 知らせた発火の記録（P3a、レビュー 2026-12-05 #33）. アラーム・予定・カウントダウンの知らせは、どのタブが知らせたかに
 * かかわらず、**発火ごとに一度だけ**にする。発火の単位は通知の key（`alarm:<配置ID>:<i>:<鳴る時刻>`、
 * `agenda:<配置ID>:<予定>:<期限>`、`countdown:<配置ID>:<日付>`）で、アラームそのものではない。
 *
 *  - 担当が別のタブへ移っても（閉じた・前面に来たタブが引き取った）、前の担当が知らせた発火を次の担当が知らせ直さない。
 *  - アプリでは localStorage（`lgd.rt:fired`。保存データの区画 `lgd.v1:` とは別で、書き出し・読み込みの対象外）に置き、
 *    同じ端末のタブで共有する。2日より古い記録と、300件を超えた古いものは捨てる。読めない・書けないときはこのタブのメモリだけ。
 *  - テストと Storybook はメモリだけ（`memoryFiredLog`）。
 */
export type FiredLog = Readonly<{
  /** Some tab already notified this firing. */
  has: (key: string) => boolean;
  /** Records that this firing was notified (`at`: when). */
  add: (key: string, at: number) => void;
}>;

export const FIRED_KEY_NAME = 'lgd.rt:fired';
const KEEP_MS = 2 * 24 * 3600_000;
const KEEP_MAX = 300;

export function memoryFiredLog(): FiredLog {
  const m = new Set<string>();
  return { has: k => m.has(k), add: (k) => { m.add(k); } };
}

/** Shared by the tabs of this device through `storage` (localStorage). */
export function storageFiredLog(storage: Pick<Storage, 'getItem' | 'setItem'>): FiredLog {
  const local = new Set<string>();
  const read = (): Record<string, number> => {
    try {
      const v: unknown = JSON.parse(storage.getItem(FIRED_KEY_NAME) ?? '{}');
      if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
      const out: Record<string, number> = {};
      for (const [k, t] of Object.entries(v)) if (typeof t === 'number' && Number.isFinite(t)) out[k] = t;
      return out;
    } catch {
      return {};
    }
  };
  return {
    has: k => local.has(k) || k in read(),
    add: (k, at) => {
      local.add(k);
      const all = { ...read(), [k]: at };
      const kept = Object.entries(all).filter(([, t]) => at - t < KEEP_MS).sort((a, b) => b[1] - a[1]).slice(0, KEEP_MAX);
      try { storage.setItem(FIRED_KEY_NAME, JSON.stringify(Object.fromEntries(kept))); } catch { /* this tab only */ }
    },
  };
}

/** The app's log (provided by `main.ts`; Storybook and tests have none and use memory). */
export const FIRED_KEY: InjectionKey<FiredLog> = Symbol('fired');
