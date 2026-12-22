import { createApp } from 'vue';
import App from './App.vue';
import './app/styles/fonts';
import './app/styles/index.css';
import { Dashboard, type SaveResult } from './app/store/store';
import { OWNER_KEY, browserLocks, webLockOwner } from './app/runtime/owner';
import { FIRED_KEY, storageFiredLog } from './app/runtime/fired';
import { setForecastCache, storageForecastCache } from './widgets/weather/adapter';
import { setTokenStore, storageTokenStore } from './widgets/github/token';
import { setScriptEngine } from './widgets/script/engine';
import { SANDBOX_ENGINE } from './widgets/script/sandbox';
import { setTrustStore, storageTrustStore } from './widgets/script/trust';
import { setAiEngine } from './widgets/localai/engine';
import { browserAiEngine } from './widgets/localai/real/browser';
import { setNetDeps } from './widgets/share/net/hub';
import { browserNetDeps } from './widgets/share/net/adapter';
import { takePairLink } from './widgets/share/net/devices';
import { NET_TRANSPORT, setShareTransport } from './widgets/share/transport';
import { cacheSharedIn, takeSharedIn } from './widgets/share/target';
import { localStore } from './app/store/persist';
import { broadcastChannel, createRecords, idbBackend, toastRecordErrors } from './app/store/records';
import { WIDGETS, WIDGET_DATA } from './widgets';
import { WIDGET_RECORDS } from './widgets/records';
import { startPwa } from './app/pwa/pwa';
import { unreadTotal } from './app/store/overlays';
import { detectEnv } from './app/store/sheets';

type SavePicker = (opts: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<{
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
}>;

/**
 * ファイルに保存 (実装ガイド 5章). With the File System Access API the user picks the place and we wait until the file
 * is written (`saved`); cancelling the picker is `cancel`. Elsewhere (or when the picker cannot be used here) a download
 * is started (`started`): the browser gives no signal when (or whether) the file was stored, so the app only says that
 * saving started.
 */
async function saveFile(json: string, filename: string): Promise<SaveResult> {
  const blob = new Blob([json], { type: 'application/json' });
  const picker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (typeof picker === 'function') {
    try {
      const h = await picker.call(window, { suggestedName: filename, types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }] });
      const w = await h.createWritable();
      await w.write(blob);
      await w.close();
      return 'saved';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancel';
      // Not allowed here (iframe, no user activation…): fall back to a download.
    }
  }
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); }, 4000);
    return 'started';
  } catch {
    return 'fail';
  }
}

// 非同期の記録の保存先（IndexedDB。スケッチの線など大きな記録、実装ガイド 7.5）. Dexie は最初に使うときに読み込む.
// Tabs tell each other which large record changed (P3d): the other tabs read it again.
const channel = broadcastChannel();
const records = createRecords(idbBackend(), channel ? { channel } : {});
/**
 * 開発の確認用（本番には入らない）: `?lgd-pending=meter,heat` で、その種類を未実装として扱う。全51種が実装済みになったあとも、
 * 未実装の種類の「準備中」の置き換え（review #9）を e2e で確かめるため（e2e/privacy-pending.spec.ts）。
 */
const devPending = (): Set<string> => {
  if (!import.meta.env.DEV) return new Set();
  try { return new Set((new URLSearchParams(window.location.search).get('lgd-pending') ?? '').split(',').filter(Boolean)); } catch { return new Set(); }
};
const pendingKinds = devPending();
// 受け渡し（P4g）: ペアリングした端末へ直接か中継で送る。鍵と端末の一覧はこの端末だけ（書き出さない）。Dashboard より前に入れる.
setNetDeps(browserNetDeps());
setShareTransport(NET_TRANSPORT);
const dash = new Dashboard({
  store: localStore(), dataDefs: WIDGET_DATA, implemented: Object.keys(WIDGETS).filter(k => !pendingKinds.has(k)), records, recordKinds: WIDGET_RECORDS,
});
toastRecordErrors(records, dash);
dash.onExport = saveFile;
// Development only (removed from production builds): e2e tests and the display test reach the store.
if (import.meta.env.DEV) (window as Window & { __lgdDash?: Dashboard }).__lgdDash = dash;
// 担当のタブ（P3a）: アラームなどの知らせは、開いているタブのうち1枚だけが出す（Web Locks）.
const owner = webLockOwner(browserLocks());
// 知らせた発火の記録（タブ間で共有し、担当が移っても同じ発火を二度知らせない、fired.ts）.
const fired = storageFiredLog(window.localStorage);
// 天気・傘の最後の予報（端末に残す。書き出し・読み込みの対象外、weather/adapter.ts）.
setForecastCache(storageForecastCache(window.localStorage));
setTokenStore(storageTokenStore(window.localStorage, window));
// スクリプトの実行（P4e）: 別の realm（sandbox の iframe＋Worker、通信は止める）。確かめたコードの記録は端末だけ（trust.ts）.
setScriptEngine(SANDBOX_ENGINE);
setTrustStore(storageTrustStore(window.localStorage));
// ローカルAI（P4f）: GPU は WebLLM（専用の Worker）、CPU は wllama。重い部品とモデルは「準備する」を押したときにだけ読む.
setAiEngine(browserAiEngine());
createApp(App, { dash }).provide(OWNER_KEY, owner).provide(FIRED_KEY, fired).mount('#app');

// ペアリングの QR から開いた（`#pair=…`）: コードの入力へ進む。ほかのアプリの「共有」から来た（`?share-target=1`）: 入れ先を選ぶ.
try {
  if (takePairLink(dash, window.location.hash)) window.history.replaceState(null, '', window.location.pathname + window.location.search);
} catch { /* not a pairing link */ }
void takeSharedIn(dash, window.location, window.history, typeof caches === 'undefined' ? null : cacheSharedIn(caches, window.location.href));

// PWA（P3c）: オフラインで開く・新しい版の帯・保存の永続化・アプリのバッジ。Service Worker は本番のビルドだけ（src/sw/sw.ts）.
const session = ((): Storage | null => { try { return window.sessionStorage; } catch { return null; } })();
startPwa(dash, {
  container: import.meta.env.PROD && 'serviceWorker' in navigator ? navigator.serviceWorker : null,
  url: import.meta.env.BASE_URL + 'sw.js',
  scope: import.meta.env.BASE_URL,
  reload: () => { window.location.reload(); },
  session,
  win: window,
  doc: document,
  now: () => Date.now(),
  storage: navigator.storage,
  isApp: detectEnv() === 'app',
  usedFonts: () => performance.getEntriesByType('resource').map(e => e.name).filter(n => n.endsWith('.woff2')),
  badge: 'setAppBadge' in navigator && 'clearAppBadge' in navigator
    ? { set: (n: number) => navigator.setAppBadge(n), clear: () => navigator.clearAppBadge() }
    : undefined,
}, { unread: () => unreadTotal(dash) });
