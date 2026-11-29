/**
 * 大きな記録の入れ物（非同期の記録の保存先 `d.records`、IndexedDB。`src/app/store/records.ts`）. 表・スクリプト・受け渡しの一覧（P2d）が使う。
 * スケッチの線（`sketch/status.ts`）と同じ決まりを、1つの値を丸ごと書く記録向けにまとめたもの。
 *
 * - 置いた1個ごとに Dashboard ごとの reactive な入れ物（`RecSlot`）を1つ持つ（部品が作り直されても・前面表示・一時利用でも同じ）。
 *   区画（`cfg`/`data`）にも書き出しにも出ない（非同期の記録の書き出しは P3）。
 * - 読み込み: `ensure` が最初に入れ物を作るとき（その配置を描く部品の setup）に1度だけ読む。読み終わるまで `loading`（部品は中身を作らない
 *   ので、読み込み中には書き換えられない）。記録が無ければ `initial(now)`（プロトタイプの初期値。書くのは利用者が変えたときだけ）。
 * - 保存: `set` のたびに値全体を `key(id)` に書く（同じキーは後勝ち）。読み込み中は書かない。
 * - 読めない記録（ほかの版・壊れた値）と読み込みの失敗: このセッションの間は上書きしない（`locked`。メモリでは使える）。読めない記録は
 *   `lockedText` で知らせる。失敗そのものは `records.onError` が知らせる（`main.ts` のトースト「表を読み込めませんでした」）。
 * - 保存先が無い Dashboard（`records: null`。ストーリー・一部のテスト）はメモリだけ。
 */
import { reactive, toRaw } from 'vue';
import type { Dashboard } from '../../app/store/store';

export type RecRead<T> = Readonly<{ state: 'ok'; value: T }> | Readonly<{ state: 'none' }> | Readonly<{ state: 'locked' }>;

export type RecSlot<T> = {
  value: T;
  /** The saved record is being read (the widget shows no content meanwhile). */
  loading: boolean;
  /** The saved record could not be read: it is kept as is (not written over) in this session. */
  locked: boolean;
};

export type RecordDef<T> = Readonly<{
  /** Record key of a placement (starts with the placement ID). */
  key: (id: string) => string;
  initial: (now: number) => T;
  /** Checks a stored value (unknown items dropped, limits applied). */
  read: (raw: unknown) => RecRead<T>;
  /** The plain value written. */
  write: (value: T) => unknown;
  /** Shown once when the stored record cannot be read. */
  lockedText: string;
}>;

export type AsyncRecord<T> = Readonly<{
  /** The placement's slot (created and read once; call from a component's setup or an operation). */
  ensure: (d: Dashboard, id: string) => RecSlot<T>;
  /** Reads without creating (the initial value when there is no slot yet). */
  peek: (d: Dashboard, id: string) => RecSlot<T>;
  /** Replaces the value and writes it (not while reading or when locked). */
  set: (d: Dashboard, id: string, value: T) => void;
  /** Resolves when the slot has been read (tests). */
  ready: (d: Dashboard, id: string) => Promise<void>;
}>;

export function asyncRecord<T>(def: RecordDef<T>): AsyncRecord<T> {
  const maps = new WeakMap<Dashboard, Record<string, RecSlot<T>>>();
  const waits = new WeakMap<RecSlot<T>, Promise<void>>();
  const of = (d: Dashboard): Record<string, RecSlot<T>> => {
    let m = maps.get(d);
    if (!m) {
      m = reactive<Record<string, RecSlot<T>>>({}) as Record<string, RecSlot<T>>;
      maps.set(d, m);
    }
    return m;
  };
  const save = (d: Dashboard, id: string, slot: RecSlot<T>): void => {
    const rs = d.records;
    if (!rs || slot.loading || slot.locked) return;
    void rs.set(def.key(id), def.write(toRaw(slot.value) as T)).catch(() => { /* reported by records.onError */ });
  };
  const load = (d: Dashboard, id: string, slot: RecSlot<T>): Promise<void> => {
    const rs = d.records;
    if (!rs) return Promise.resolve();
    return rs.get(def.key(id)).then((raw) => {
      const r = def.read(raw);
      if (r.state === 'ok') slot.value = r.value;
      else if (r.state === 'locked') { slot.locked = true; d.toast(def.lockedText, 'warn'); }
      slot.loading = false;
    }, () => {
      slot.locked = true;
      slot.loading = false;
    });
  };
  const ensure = (d: Dashboard, id: string): RecSlot<T> => {
    const m = of(d);
    const cur = m[id];
    if (cur) return cur;
    m[id] = { value: def.initial(d.now()), loading: !!d.records, locked: false };
    const slot = m[id];
    waits.set(slot, load(d, id, slot));
    return slot;
  };
  return {
    ensure,
    peek: (d, id) => of(d)[id] ?? { value: def.initial(d.now()), loading: false, locked: false },
    set: (d, id, value) => {
      const slot = ensure(d, id);
      slot.value = value;
      save(d, id, slot);
    },
    ready: (d, id) => waits.get(ensure(d, id)) ?? Promise.resolve(),
  };
}
