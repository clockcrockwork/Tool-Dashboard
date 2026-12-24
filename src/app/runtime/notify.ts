/**
 * 共通の通知（p2a-followup.md 2・3章、仕様書 4章「許可のお願い」、実装ガイド 4章「通信と許可の出し方」・7.2）.
 *
 * 対象は登録の `perm` に `'notify'` を持つ種類。種類は送る内容（文・重さ・重複を見分ける key）を渡すだけにし、次はここが受け持つ。
 *  - 通知の設定: その種類の `tg` の項目 `notify`（ポモドーロ「完了を通知」など）。項目が無い種類（アラーム）は常にオン。
 *    オフなら何も出さない（プロトタイプと同じ）。通知できるかどうかは実行の可否にしない（実行は呼ぶ側が続ける）。
 *  - 許可の状態: 共通の `permOf(d, 'notify')`（`Notification.permission` と Permissions API。保存しない）。通知の仕組みが
 *    無い環境は「断られた」と同じ（トーストだけで知らせる）。
 *  - 人前では隠す: 隠している配置の知らせは、どの種類でも同じ伏せた文にする（ウィジェット名・時刻・内容を出さない）。
 *  - 出し分け: 画面の中は必ずトースト。タブが裏にあって許可済みなら、ブラウザの通知も出す（開いている間だけ。Web Push は使わない）。
 *  - 重複の防止: 同じ key は1度だけ。伏せた知らせは、出ているあいだ重ねない（ブラウザの通知は同じ tag で置き換える）。
 *
 * 許可の状態・お願いのカード・ブラウザへの問い合わせ・断られたときの表示は、どの許可でも共通の `permission.ts` が受け持つ。
 * OS の通知の出し方（`BROWSER_NOTIFY`）: スマホ（Android・iPhone のホーム画面アプリ）は `new Notification()` を受け付けず、Service Worker
 * の `showNotification()` からだけ出せる。PC は今までどおりページから出し、だめなら Service Worker から出す。押したらアプリを前に出す
 * のは `src/sw/sw.ts`（`notificationclick`）。設定パネルの案内（許可する・試す・使えない理由）は `notifyHelp()`。
 *
 * ここに残すのは通知に特有のこと: お願いを出すかどうか（通知の設定がオン・この配置で「通知しない」を選んでいない）と
 * 「通知しない」（通知の設定をオフにする）、送る・伏せる。お願いは必ず明示の操作（スタート・スイッチ）から `askNotify()` で始め、
 * 「通知を許可」を押したときだけブラウザに問い合わせる。断られた・閉じたときも、続きの操作は止めない。
 */
import { effectScope, reactive, watch } from 'vue';
import type { Dashboard } from '../store/store';
import type { ToastKind } from '../store/types';
import { defOf } from '../registry/instances';
import type { WidgetDef } from '../registry/registry';
import { detectEnv, type EnvKind } from './env';
import {
  answerOpenAsks, askPerm, browserPermOf, permAskOf, permOf, requestPerm, resetPermBrowser, setPermAsk, type AskCopy, type PermState,
} from './permission';

/** `ok` 許可済み, `no` 断られた・この環境では出せない, `''` まだ聞いていない. */
export type NotifyPerm = PermState;

/** 伏せた知らせの文（p2a-followup.md 2章。どの種類でも同じ）. */
export const VEILED_TOAST = '通知があります。人前では隠すがオンなので、内容はウィジェットで確認してください';
export const VEILED_TITLE = '通知があります';
export const VEILED_BODY = '人前では隠すがオンなので、内容はダッシュボードで確認してください';
/** The browser notification tag of the hidden-content notice (a newer one replaces the older). */
export const VEILED_TAG = 'lgd-veiled';
const TRY_TITLE = '通知のテスト';
/** 設定パネルの一文（実装ガイド 7.2「閉じている間の知らせ」）. */
export const OPEN_ONLY_NOTE = 'ダッシュボードを開いている間だけ知らせます';

/** What a kind sends. */
export type NotifyMsg = Readonly<{
  /** Same key → sent once (e.g. `alarm:<配置ID>:<i>:<鳴る時刻>`, `pomo:<配置ID>:<実行ID>`). */
  key: string;
  /** Toast text (「アラーム 07:00」「ポモドーロ完了」). */
  text: string;
  /** Browser notification title (default: `text`) and body. */
  title?: string;
  body?: string;
  /** Weight (toast kind). */
  kind?: ToastKind;
  /**
   * The toast stays with 「止める」 until pressed (an alarm that rings: someone away from the desk must still see it when
   * back; review 2026-12-04 #23). Otherwise it fades like any toast.
   */
  stay?: boolean;
}>;
/** `off` 通知の設定がオフ・通知を使わない種類, `dup` 同じ key を送り済み, `shown` 種類の文で出した, `veiled` 伏せた文で出した. */
export type NotifySent = 'off' | 'dup' | 'shown' | 'veiled';

/** The browser side of sending, replaceable in tests (`setNotifyApi`). The permission is read by `permission.ts`. */
export type NotifyApi = Readonly<{
  /** Resolves false when it could not be shown (nothing = not known). */
  show: (title: string, body: string, tag: string) => Promise<boolean> | void;
  /** Closes the browser notification shown with `tag` (if it is still there). */
  close?: (tag: string) => void;
  /** Closes the ones still on the device that this page did not show itself, but for the texts without any content. */
  closeOld?: () => void;
  /** The page is not being looked at (`document.hidden`). */
  hidden: () => boolean;
  /**
   * The page has the focus (`document.hasFocus()`). A visible tab without it (another app in front of the browser) also gets
   * the browser notification (review 2026-12-04 #23). Missing = focused.
   */
  focused?: () => boolean;
}>;

/** Browser notifications still shown by the page, by tag (closed when their placement becomes hidden in public; U10). */
const osShown = new Map<string, Notification>();
/** The ones shown by the Service Worker, by tag: Safari keeps no usable `tag`, so they are found by their text as well. */
const swShown = new Map<string, { title: string; body: string }>();
/** Showing and closing through the Service Worker take turns (a notice hidden right after it was sent is still closed). */
let swTurn: Promise<unknown> = Promise.resolve();

/** `renotify`: a notice that replaces one with the same tag (the hidden-content notice) sounds again. */
const showOpts = (body: string, tag: string): NotificationOptions & { renotify: boolean } => ({ body, tag, renotify: true });

function pageShow(title: string, body: string, tag: string): boolean {
  try {
    const N = typeof window !== 'undefined' && 'Notification' in window ? window.Notification : null;
    if (!N) return false;
    const shown = new N(title, showOpts(body, tag));
    osShown.set(tag, shown);
    shown.addEventListener('close', () => { if (osShown.get(tag) === shown) osShown.delete(tag); });
    return true;
  } catch {
    return false; // phones throw here: only a Service Worker may show one
  }
}

/** The app's Service Worker (production builds only), when it can show notifications. */
async function swReg(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  const r = await navigator.serviceWorker.getRegistration();
  return r?.active && 'showNotification' in r ? r : null;
}

function inTurn<T>(fn: () => Promise<T>, failed: T): Promise<T> {
  const p = swTurn.then(fn).catch(() => failed);
  swTurn = p;
  return p;
}

const swShow = (title: string, body: string, tag: string): Promise<boolean> => inTurn(async () => {
  const r = await swReg();
  if (!r) return false;
  await r.showNotification(title, { ...showOpts(body, tag), icon: new URL('icons/icon-192.png', r.scope).href });
  swShown.set(tag, { title, body });
  if (swShown.size > SENT_MAX) swShown.delete(swShown.keys().next().value ?? '');
  return true;
}, false);

const swClose = (tag: string): void => {
  void inTurn(async () => {
    const was = swShown.get(tag);
    if (!was) return;
    swShown.delete(tag);
    for (const n of await (await swReg())?.getNotifications() ?? []) {
      if (n.tag === tag || (!n.tag && n.title === was.title && n.body === was.body)) n.close();
    }
  }, undefined);
};

/** The Service Worker's notifications outlive the page (phones drop pages in the background), `swShown` does not. */
const swCloseOld = (): void => {
  void inTurn(async () => {
    const mine = [...swShown];
    for (const n of await (await swReg())?.getNotifications() ?? []) {
      const known = mine.some(([tag, t]) => n.tag ? n.tag === tag : n.title === t.title && n.body === t.body);
      if (!known && n.title !== VEILED_TITLE && n.title !== TRY_TITLE) n.close();
    }
  }, undefined);
};

export const BROWSER_NOTIFY: NotifyApi = {
  show: async (title, body, tag) => {
    // Phones: the constructor is refused, and on some it only does nothing, so the Service Worker comes first there.
    if (detectEnv() === 'pc') return pageShow(title, body, tag) || swShow(title, body, tag);
    return await swShow(title, body, tag) || pageShow(title, body, tag);
  },
  close: (tag) => {
    const shown = osShown.get(tag);
    osShown.delete(tag);
    try { shown?.close(); } catch { /* already gone */ }
    swClose(tag);
  },
  closeOld: swCloseOld,
  hidden: () => typeof document !== 'undefined' && document.hidden,
  focused: () => typeof document === 'undefined' || document.hasFocus(),
};

let api: NotifyApi = BROWSER_NOTIFY;

type Notifier = {
  /** 「通知しない」 on a kind without a 通知の設定: not asked again for this placement in this session. */
  declined: Set<string>;
  sent: Map<string, number>;
  veilToast: number | null;
  /** Browser notifications shown with the placement's own text: tag → placement. */
  os: Record<string, string>;
};

const notifiers = new WeakMap<Dashboard, Notifier>();

function notifier(d: Dashboard): Notifier {
  let n = notifiers.get(d);
  if (!n) {
    const os = reactive<Record<string, string>>({});
    // 「人前では隠す」 turned on (U10): a browser notification with the placement's text cannot be changed, so it is closed.
    // The notice on the page stays, with the hidden-content text (`Dashboard.toastText`), and so does its 「止める」.
    effectScope(true).run(() => {
      watch(() => Object.entries(os).filter(([, id]) => d.veiled(id)).map(([tag]) => tag), (tags) => {
        for (const tag of tags) { api.close?.(tag); delete os[tag]; }
      }, { flush: 'sync' });
    });
    n = { declined: new Set(), sent: new Map(), veilToast: null, os };
    notifiers.set(d, n);
  }
  return n;
}

const usesNotify = (def: WidgetDef | undefined): boolean => !!def?.perm.includes('notify');

/**
 * 「人前では隠す」 and the notifications of an earlier load of the page (review 2026-12-24): they stay on the device, and whose
 * they are is no longer known, so all of them are closed when a placement that notifies becomes hidden, or is at the start.
 * Called in the runtime's scope.
 */
export function closeOldWhenVeiled(d: Dashboard): void {
  watch(() => d.g.order.filter(id => usesNotify(defOf(id)) && d.veiled(id)), (ids, was) => {
    if (ids.some(id => !was?.includes(id))) api.closeOld?.();
  }, { immediate: true, flush: 'sync' });
}

/** The kind's 通知の設定 key (`tg` field `notify`), or null when it has none (always on). */
export function notifySettingKey(def: WidgetDef | undefined): string | null {
  return def?.f.some(f => f.k === 'notify' && f.t === 'tg') ? 'notify' : null;
}

/** 通知の設定 of a placement: its `notify` setting, or on for a kind without one. False for kinds without `perm: notify`. */
export function notifyOn(d: Dashboard, id: string): boolean {
  const def = defOf(id);
  if (!usesNotify(def)) return false;
  const k = notifySettingKey(def);
  return k === null || !!d.cfgOf(id, k);
}

export function notifyPermOf(d: Dashboard): NotifyPerm {
  return permOf(d, 'notify');
}

/**
 * Asks the browser (only from 「通知を許可」 of the settings). Anything but 「許可」 counts as no for this session. Allowed: the
 * request cards that wait for the same answer go on. The browser's question closed without an answer changes nothing in the
 * settings, so it is told.
 */
export async function requestNotify(d: Dashboard): Promise<'ok' | 'no'> {
  const r = await requestPerm(d, 'notify');
  if (r === 'ok') answerOpenAsks(d, 'notify');
  else if (browserPermOf('notify') === 'prompt') d.toast('通知は許可されませんでした。もう一度押すか、ブラウザの設定で許可できます', 'info');
  return r;
}

function decline(d: Dashboard, id: string): void {
  const k = notifySettingKey(defOf(id));
  if (k) d.setCfg(id, k, false);
  else notifier(d).declined.add(id);
}

/**
 * Starts a notification request for an explicit operation of a placement (スタート、スイッチをオン), through the shared
 * request (`askPerm`). Asks only when the kind notifies, its 通知の設定 is on, this placement has not declined, the
 * permission has not been answered and the placement is not hidden in public; the frame shows the card and `then` runs
 * after the answer (「通知を許可」「通知しない」「このまま始める」). Otherwise `then` runs at once. Returns whether the card is shown.
 */
export function askNotify(d: Dashboard, id: string, copy: AskCopy, then?: () => void): boolean {
  if (!notifyOn(d, id) || notifier(d).declined.has(id)) { then?.(); return false; }
  return askPerm(d, id, 'notify', {
    copy,
    ...(then ? { then } : {}),
    alt: () => { decline(d, id); then?.(); },
  });
}

/** 設定パネルの案内: いまの状態と、できること（`ask` 許可を求める、`try` 試しに1つ出す）. */
export type NotifyHelp = Readonly<{ text: string; act: { kind: 'ask' | 'try'; label: string } | null }>;

/** Reads the browser now (the answer may have changed in the settings of the device). `env` for tests. */
export function notifyHelp(env: EnvKind = detectEnv()): NotifyHelp {
  switch (browserPermOf('notify')) {
    case 'granted': return { text: '', act: { kind: 'try', label: '通知を試す' } };
    case 'prompt': return { text: 'この端末では、まだ通知を許可していません', act: { kind: 'ask', label: '通知を許可' } };
    case 'denied': return {
      text: env === 'pc' ? '通知が断られています。アドレスバー左のボタンで許可できます' : '通知が断られています。端末の設定かブラウザの設定の「通知」で許可できます', act: null,
    };
    default: return {
      text: env === 'ios' ? 'iPhone・iPad では、ホーム画面に置いたアプリで通知を使えます。共有ボタンの「ホーム画面に追加」から置けます' : 'このブラウザでは通知を出せません。画面の中だけで知らせます', act: null,
    };
  }
}

/** 「通知を試す」: shows one now, also while the page is looked at. */
export async function tryNotify(d: Dashboard): Promise<void> {
  const ok = await api.show(TRY_TITLE, 'この端末で通知を出せます', 'lgd-try');
  if (ok === false) d.toast('通知を出せませんでした。画面の中だけで知らせます', 'warn');
  else d.toast('通知を1つ出しました。見えないときは、端末の通知の設定を確かめてください', 'info');
}

/** Shows (or clears) a notification request card as is: stories and tests only. */
export function setNotifyAsk(d: Dashboard, id: string, st: 'ask' | 'no' | null, copy: AskCopy = {}, then?: () => void): void {
  setPermAsk(d, id, 'notify', st, { copy, ...(then ? { then } : {}), alt: () => { decline(d, id); then?.(); } });
}

export function notifyAskOf(d: Dashboard, id: string): 'ask' | 'no' | null {
  const a = permAskOf(d, id);
  return a?.perm === 'notify' ? a.st : null;
}

function veilToastShown(d: Dashboard, n: Notifier): boolean {
  return n.veilToast !== null && d.ui.toasts.some(t => t.id === n.veilToast && !t.out);
}

/** Keys remembered for the duplicate check (oldest dropped first). */
const SENT_MAX = 200;

/**
 * Sends one notice of a placement (see the header). Nothing is sent when the 通知の設定 is off or the key was sent already.
 * While the placement is hidden in public the generic hidden-content texts are used instead of `msg`.
 */
export function notify(d: Dashboard, id: string, msg: NotifyMsg): NotifySent {
  if (!notifyOn(d, id)) return 'off';
  const n = notifier(d);
  if (n.sent.has(msg.key)) return 'dup';
  n.sent.set(msg.key, d.now());
  if (n.sent.size > SENT_MAX) n.sent.delete(n.sent.keys().next().value ?? '');
  const away = api.hidden() || !(api.focused?.() ?? true);
  const system = permOf(d, 'notify') === 'ok' && browserPermOf('notify') === 'granted' && away;
  // 「止める」 only closes the notice for now: there is no sound yet (U2). When a sound comes, stop it here as well
  // (docs/lgd/deferred.md, review 2026-12-05 #23).
  const stop = msg.stay ? { label: '止める', fn: () => {} } : null;
  if (d.veiled(id)) {
    if (!veilToastShown(d, n)) n.veilToast = d.toast(VEILED_TOAST, 'info', stop, { stay: !!msg.stay });
    if (system) void api.show(VEILED_TITLE, VEILED_BODY, VEILED_TAG);
    return 'veiled';
  }
  d.toast(msg.text, msg.kind ?? 'info', stop, { stay: !!msg.stay, of: id, veil: VEILED_TOAST });
  if (system) {
    const tag = 'lgd-' + msg.key;
    void api.show(msg.title ?? msg.text, msg.body ?? '', tag);
    n.os[tag] = id;
    const tags = Object.keys(n.os);
    if (tags.length > SENT_MAX) delete n.os[tags[0] ?? ''];
  }
  return 'shown';
}

/** Tests: replace the browser side of sending (call before the Dashboard's first notify call). */
export function setNotifyApi(a: NotifyApi): void {
  api = a;
}
/** Tests: back to the browser (sending and the permission side). */
export function resetNotifyApi(): void {
  api = BROWSER_NOTIFY;
  resetPermBrowser();
}
