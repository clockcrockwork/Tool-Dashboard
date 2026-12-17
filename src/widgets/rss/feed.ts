/**
 * RSS の取り先（P4d、docs/lgd/p4.md「P4d RSS」）. 設定「データ」で 見本（既定）・中継 を選ぶ。
 *
 * - 見本: 今までどおり（未接続の輪。何も外へ送らない。`status.ts` の `rssSource`）。
 * - 中継: 記録の購読するフィード（`subs`）を、設定「中継の URL」の中継（同梱の `relay/`）を通して取る。取得・更新は共通の仕組み
 *   （`../shared/source.ts`: 表示中だけ・古ければ取り直す・止めたら古い応答を捨てる・「もう一度」）。
 * - 中継の URL が空なら「接続する」の空の状態（利用者の決定 2026-12-15）。取った内容は端末に残さない（再読み込みのあとは読み込み中から）.
 */
import { computed, ref, type ComputedRef } from 'vue';
import { REGISTRY } from '../../app/registry/registry';
import type { Dashboard } from '../../app/store/store';
import { externalSource, type SourcePlace } from '../shared/source';
import type { WxState } from '../weather/weather';
import { currentFeedsAdapter, RelayError, type FeedsAdapter, type LiveFeed } from './adapter';
import { liveSubs, relayUrlOk, subsOf, type LiveSub } from './subs';

export const FD_SAMPLE = '見本';
export const FD_RELAY = '中継';

const every = REGISTRY.rss?.refresh?.every;
/** 取り直す間隔（登録の `refresh`）. */
export const FEEDS_REFRESH_MS = (typeof every === 'number' ? every : 30 * 60) * 1000;

/**
 * 取得のキー: 中継の URL・取ってよいか（中継につなぐ・オンライン・フィードがある）・フィードの名前と URL. 取ってよくなければ
 * 取らない（見本・オフライン・中継やフィードが無い）.
 */
const SEP = '\n';
const keyOf = (relay: string, go: boolean, subs: readonly LiveSub[]): string => [relay, go ? '1' : '', ...subs.map(s => s.name + '\t' + s.url)].join(SEP);
const goOfKey = (key: string): boolean => key.split(SEP)[1] === '1';
function partsOf(key: string): { relay: string; subs: LiveSub[] } {
  const [relay = '', , ...rest] = key.split(SEP);
  return { relay, subs: rest.map((l) => { const i = l.indexOf('\t'); return { name: l.slice(0, i), url: l.slice(i + 1) }; }) };
}

/** 中継から取るときの取り先（置いた1個ごと）. 取った内容は端末に残さないので、始めは無し（すぐ取る）. */
export const feedsSource = externalSource<readonly LiveFeed[] | null>({
  initial: () => null,
  // 取得は置いた1個ごとの `use`・`retry` に渡す（取れなかった理由を残すため）.
  adapter: () => ({ fetch: () => Promise.reject(new Error('no feeds adapter')) }),
  refreshMs: FEEDS_REFRESH_MS,
  empty: v => !!v && !v.some(f => f.items.length > 0 || f.fail !== null),
  initialAt: () => 0,
  skip: key => !goOfKey(key),
});

/** Why nothing can be shown now. '' otherwise. */
export type RssWhy = '' | 'offline' | 'norelay' | 'relayurl' | 'nosubs' | 'origin' | 'relay';

export type RssFeed = Readonly<{
  live: ComputedRef<boolean>;
  place: SourcePlace<readonly LiveFeed[] | null>;
  /** The feeds of the subscriptions set now (null: none yet). */
  feeds: ComputedRef<readonly LiveFeed[] | null>;
  state: ComputedRef<WxState>;
  why: ComputedRef<RssWhy>;
  /** When the shown feeds were fetched (null: none). */
  last: ComputedRef<number | null>;
  retry: () => void;
}>;

/** The text for `why` ([message, action, sub]; 「接続する」「設定を開く」 open the settings, 「もう一度」 fetches again). */
export function whyText(why: Exclude<RssWhy, ''>, origin: string): readonly [string, string, string] {
  switch (why) {
    case 'offline': return ['オフラインです', '', 'つながると取得します'];
    case 'norelay': return ['中継につないでいません', '接続する', '設定に中継の URL を入れます'];
    case 'relayurl': return ['中継の URL を使えません', '設定を開く', 'https の URL を入れます'];
    case 'nosubs': return ['フィードがありません', '設定を開く', '設定でフィードを足します'];
    case 'origin': return ['中継がこのページを許していません', '設定を開く', '中継の ALLOWED_ORIGINS に ' + origin + ' を入れます'];
    case 'relay': return ['中継につながりません', 'もう一度', '中継の URL と、中継が動いているかを確かめてください'];
  }
}

/** The line shown in place of a feed's items when it could not be fetched. */
export function feedFailText(f: NonNullable<LiveFeed['fail']>): string {
  switch (f) {
    case 'url': return 'このフィードの URL は中継が使えません';
    case 'notfeed': return 'フィードではありませんでした（RSS・Atom を入れてください）';
    case 'large': return 'フィードが大きすぎます（1MB まで）';
    case 'upstream': return 'このフィードを取得できませんでした';
  }
}

/**
 * While the widget is mounted: fetches and refreshes the feeds of its subscriptions through its relay while it is shown
 * (中継 only). `adapter` replaces the network side (tests).
 */
export function useRss(d: Dashboard, id: string, adapter?: FeedsAdapter): RssFeed {
  const live = computed(() => d.cfgOf(id, 'fd') === FD_RELAY);
  const relay = computed(() => String(d.cfgOf(id, 'relay') ?? '').trim());
  const relayOk = computed(() => relayUrlOk(relay.value));
  const subs = computed(() => liveSubs(subsOf(d, id)));
  const key = (): string => keyOf(relay.value, live.value && relayOk.value && d.ui.online && subs.value.length > 0, subs.value);
  /** The last failure of the relay itself (cleared by a success). */
  const fail = ref<RelayError | null>(null);
  const opts = {
    adapter: {
      fetch: (k: string, signal: AbortSignal): Promise<LiveFeed[]> => {
        const p = partsOf(k);
        return (adapter ?? currentFeedsAdapter()).fetch(p.relay, p.subs, signal).then((rows) => {
          fail.value = null;
          return rows;
        }, (e: unknown) => {
          if (!signal.aborted) fail.value = e instanceof RelayError ? e : new RelayError('relay');
          throw e;
        });
      },
    },
  };
  const place = feedsSource.use(d, id, key, opts);
  const feeds = computed<readonly LiveFeed[] | null>(() => {
    if (!live.value) return null;
    // 中継やフィードを変えた直後は、前の内容を出さない（届くまで読み込み中）.
    const p = partsOf(place.key);
    const same = p.relay === relay.value && p.subs.length === subs.value.length && p.subs.every((s, i) => s.name === subs.value[i]?.name && s.url === subs.value[i]?.url);
    return same ? place.val : null;
  });
  const why = computed<RssWhy>(() => {
    if (!live.value) return '';
    if (!relay.value) return 'norelay';
    if (!relayOk.value) return 'relayurl';
    if (!subs.value.length) return 'nosubs';
    if (!d.ui.online) return feeds.value ? '' : 'offline';
    if (place.st !== 'err') return '';
    return fail.value?.kind ?? '';
  });
  const state = computed<WxState>(() => {
    const w = why.value;
    if (w === 'norelay' || w === 'nosubs') return 'empty';
    if (w === 'relayurl') return 'err';
    if (!d.ui.online) return feeds.value ? 'ok' : 'err';
    const st = place.st;
    if (!feeds.value && (st === 'ok' || st === 'stale')) return 'load';
    return st;
  });
  return {
    live, place, feeds, state, why,
    last: computed(() => (feeds.value ? place.at : null)),
    retry: () => { feedsSource.retry(d, id, key(), opts); },
  };
}
