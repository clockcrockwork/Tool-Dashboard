# データの取り口（フィード）と表示部品の分け方

利用者の決定（2026-12-03）で、次の 2 つが決まった。

- メーターは、端末の状態を読む**ステータス表示**のウィジェットにする。
- 「メーターの見せ方は使うが、取り先が違う」ウィジェットが出てくる前提で、スキーマと取り込み方を設計する。

この文書はその設計である。棒・折れ線・円・ヒートマップ・ドーナツのデータの入れ方は P4a で同じ形に載せた（5章、[p4](./p4.md)「P4a データ表示の入れ方」）。

コードは次の 4 つのファイル。

- `src/widgets/shared/feed.ts`（形と `useFeed`）
- `src/widgets/shared/meter.ts`・`MeterView.vue`（メーターの表示部品）
- `src/widgets/meter/device.ts`（端末の取り先）

## 1. 考え方：見せ方と取り先を分ける

```text
取り先（Feed）                 読み取りの結果（Reading）        表示部品（View）
device.battery ─┐
device.storage ─┼─ useFeed ──▶ { state, value?, note? } ──▶ MeterView（行ごと）
widget.todo    ─┘                                          BarView・LineView・PieView・HeatView・DonutView（P4a）
```

- **表示部品は取り先を知らない。**
  - 受け取るのは、行（系列）ごとの `Reading` だけ。
  - 取り先を変えるときは、ウィジェットの `.vue` でフィードを付け替える。表示部品には手を入れない。
- **フィードは表示を知らない。**
  - 返すのは、決まった形の値（メーターなら `Gauge = { pct: 0〜100 }`）と状態だけ。
- **値が無いときに見本で埋めない。**
  - 読み込み中・読めない・失敗では、帯を空にして記号を出す。
  - 「見本・模擬を本物に見せない」の決まり（[rules.md](./rules.md) 4章）に従う。

## 2. スキーマ（`src/widgets/shared/feed.ts`）

| 名前 | 形 | 意味 |
| --- | --- | --- |
| `FeedOrigin` | `'device' \| 'widget' \| 'manual' \| 'external'` | 取り先の分類。端末・別のウィジェットの記録・手入力・外部（P4、`adapter.ts` の向こう） |
| `FeedState` | `'load' \| 'ok' \| 'none' \| 'err'` | 読み込み中・値がある・**この環境では読めない**・**読み損ねた** |
| `Reading<T>` | `{ state, value?, note? }` | 読み取りの結果。`value` を持つのは `ok` のときだけ。`note` には、何を読んだか、なぜ読めないかを人に見せる文で入れる |
| `Feed<T>` | `{ id, origin, read(), watch?(cb) }` | `id` は `分類.名前`（`device.battery`）。`read()` は reject しない（読めなければ `none`、失敗なら `err` を返す）。`watch` は変化を知らせるときだけ持ち、返り値で購読をやめる |
| `Gauge` | `{ pct: number }` | メーター 1 本分の値（0〜100）。`toPct(part, whole)` で作る（範囲外は端に寄せる。数でなければ null） |

### 読み方の決まり（`useFeed(d, id, feed)`）

- 読むのは、**その配置が表示中で、タブが前面のとき**（`drawnNow`）だけ。
  - 表示されたときに 1 回読む。
  - `watch` があれば、表示中の間だけ購読する。
- **timer では取り直さない。**
  - 「何も起きなければ何もしない」（issue #30）を守るため。
  - 変化を知らせない取り先は、`watch` の中で「タブが前面に戻ったとき」などの出来事をきっかけに読み直す。
- 表示されなくなったとき、または部品が外れたときに購読を止める。そのあとに届いた古い結果は捨てる。
- **保存しない。** 読み取りの結果は、記録にも設定にも入れない。保存が要る取り先は、その記録を持つウィジェットの側で `WidgetDataDef` に持つ。

### `none` と `err` を分ける理由

- `none`（「この環境では読めません」）は、ブラウザや端末に API が無い状態。待っても変わらないので、取り直しを勧めない。
- `err`（「読み取れませんでした」）は一時的な失敗で、次に表示されたときに読み直す。
- P2e で「モデルの状態」と「ウィジェットの状態」を混ぜた反省（[HANDOFF](./HANDOFF.md) 7章）から、状態は**読めるかどうか**の軸だけで持つ。

## 3. メーターの表示部品（`MeterView.vue`・`meter.ts`）

```ts
type MeterRow = { key: string; label: string; icon: string /* path の d */; color?: string; reading: Reading<Gauge> };
```

- 見た目はプロトタイプの `.mt` の行そのまま（帯・アイコン・幅 20px の数）。
- 文言は `meterText(reading)` が決める。

| 状態 | 数の欄 | ツールチップ（`title`） |
| --- | --- | --- |
| `ok` | 四捨五入した数 | `62%（note）` |
| `load` | `…` | 読み込み中 |
| `none` | `—` | この環境では読めません（note） |
| `err` | `—` | 読み取れませんでした（note） |

- 行には `data-meter="<key>"` と `data-state="<state>"` を付ける（e2e が見る）。

**別の取り先で使う例**（P4 以降）：「TODO の進み具合」を、メーターの見せ方で出す場合。

```ts
const todoFeed: Feed<Gauge> = {
  id: 'widget.todo', origin: 'widget',
  read: async () => { const it = d.dataOf<TodoData>('todo')?.items ?? []; return { state: 'ok', value: { pct: toPct(it.filter(x => x.done).length, it.length || 1) ?? 0 } }; },
};
// 記録の変化は Vue の reactive で追える。watch を持たせる代わりに computed で Reading を作ってもよい（その場合 useFeed は不要）
```

## 4. 端末の取り先（`src/widgets/meter/device.ts`）

ブラウザが読ませてくれる範囲だけを読み、**その範囲を名前と note に書く**（端末全体の値に見せない）。

| 行 | API | 読むもの | 読めない環境 | 変化の知らせ |
| --- | --- | --- | --- | --- |
| バッテリー | `navigator.getBattery()` | 残量と充電中かどうか | Safari・Firefox（`none`） | `levelchange`・`chargingchange` |
| 大きな記録（ストレージ） | `navigator.storage.estimate()` | **このサイトが使える量のうちの使用中**（端末の空き容量はブラウザから読めない）。IndexedDB などの大きな記録の量で、設定の保存先（localStorage）は入らないことが多い | API が無いブラウザ（`none`） | 無い → タブが前面に戻ったら読み直す |
| 設定の保存先 | `d.savedChars()`（localStorage のこのサイトのキーと値の文字数） | **目安の 500 万文字（約5MB）のうちの使用中**。「容量がいっぱいで保存できません」はこちらがいっぱいのとき（利用者の決定 2026-12-04 U7、`meter/settings-store.ts`） | 保存先を読めない（`err`） | 無い → タブが前面に戻ったら読み直す |
| メモリ | `performance.memory`（Chromium 系・非標準） | **このページの JS が使える量のうちの使用中**（端末全体のメモリ使用率はブラウザから読めない） | Chromium 以外（`none`、note に理由） | 無い → タブが前面に戻ったら読み直す |

- **許可を求めない。** どの API も許可が要らない。
- **外へ送らない。**
- **lint**：これらの API（`navigator.getBattery`・`navigator.storage`・`navigator.deviceMemory`・`performance.memory`）は、`device.ts` 以外で使うと ESLint が止める（[rules.md](./rules.md) G3）。
- **再現度テスト**：`vrt/lib/env.ts` が、この 3 つの API をプロトタイプの見本と同じ値（82・61・47）を返す固定の端末に差し替える。
  - アプリは本物と同じ経路で読む。
  - `performance.memory` は、`page.clock` が `performance` を差し替えるので、時刻の固定のあとに置く。

## 5. グラフの取り先（P4a、2026-12-15）

4 章までの考え方のまま、グラフも見せ方と取り先を分けた。決まりの一覧は [p4](./p4.md)「P4a データ表示の入れ方」。

| 層 | 場所 | 中身 |
| --- | --- | --- |
| 値の形 | `shared/feed.ts` | `Point = { label, v }`、`Series = { points }`（棒・折れ線）、`Parts = { items }`（円）、`Grid = { levels }`（ヒートマップ）、`Ratio = { done, total }`（ドーナツ） |
| 読み方 | `shared/series.ts` | 手入力の文字（`parseManual`・`parseRatio`）と表の行（`tablePoints`）から点を作る純粋な関数。値の形へ詰める（`toSeries`・`toParts`・`toGrid`） |
| 取り先 | `shared/chart-feed.ts` | 設定「データ」（`fd`）で 見本・手入力・表 を選び、`Reading<Point[]>` を作る（`useChartData`）。表は表のウィジェットの記録の入れ物を読むだけで書かない |
| 表示部品 | `shared/BarView.vue` など | 値の形だけを受け取る。値が無い・読めないときは `ChartNote.vue` が理由を出す（見本で埋めない） |
| ウィジェット | `bar/BarWidget.vue` など | 取り先を選んで表示部品に渡す薄い殻 |

- 手入力と表は、変わったときに Vue の reactive で追う（設定と記録の入れ物がどちらも reactive なので、`watch` を持つフィードにしない）。timer では読み直さない。
- 外部（`external`）の取り先は、P4b 以降の `adapter.ts` の境界に足す（6章）。
- 表の中にグラフを置く形（表のウィジェットの行としてグラフを出す）は、まだ作っていない。表示部品はそのまま使える。

## 6. 外部の取り先（P4b 天気・傘、2026-12-16）

外部の情報は、表示中だけ取り・古ければ取り直す共通の仕組み（`shared/source.ts`）に載せる。決まりの一覧は [p4](./p4.md)「P4b 天気・傘」。

| 層 | 場所 | 中身 |
| --- | --- | --- |
| 取得の境界 | `weather/adapter.ts` | `fetch` はここだけ（ESLint の G3。`src/widgets/**/adapter.ts` が例外の場所）。最後の予報を端末に残す入れ物（`ForecastCache`、`lgd.rt:wx`）もここ |
| 読み方 | `weather/forecast.ts` | 応答の形を確かめて `Forecast`（1時間ごと・1日ごと。緯度・経度は入れない）にする純粋な関数と、天気・傘の表示の計算 |
| 取り先 | `weather/feed.ts` | 設定「データ」で 見本・Open-Meteo を選び、場所と取得先の URL から取得のキーを作る（`useForecast`）。天気と傘で共通 |
| 共通の仕組み | `shared/source.ts` | 表示中だけ・古ければ取り直す・古い応答を捨てる・「もう一度」。P4b で、始めの値の時刻（`initialAt`。残した予報は自分の時刻、無ければすぐ取る）と、取らないキー（`skip`。オフライン・見本・使えない URL）を足した |

- 見本・模擬を本物に見せない（1章）: 見本のときは未接続の輪。取った内容を残して出すときは「更新中」か塗った点を伴わせる。欠けた枠は作り足さない。
- 外へ送る先（取得先の URL）は登録の項目に `dest: true` を付け、読み込んだデータからは既定と違う値を取らない（確認のダイアログに書く）。P4c 以降の取得先も同じ。
- 自分から取り直す取り先は、失敗のあとも次の間隔で取り直す。取得の失敗から始めた取得は「更新中」を経て、取れたら失敗を外す（表示テストで決めた状態だけは `forced` で残す）。
- 4章の端末の取り先と違い、外部の取り先は timer で取り直す（30分）。ただし表示中だけで、表示していない間・部品が外れたあとは何もしない（idle の決まり）。

## 7. 外部の取り先（P4c GitHub PR、2026-12-16）

6章と同じ共通の仕組みに載せる。決まりの一覧は [p4](./p4.md)「P4c GitHub PR」。

| 層 | 場所 | 中身 |
| --- | --- | --- |
| 取得の境界 | `github/adapter.ts` | `fetch` はここだけ（G3）。送り先が `https://api.github.com/` で始まることを確かめ、トークンがあれば `Authorization` を付ける。HTTP の失敗は理由（`GithubError`: トークン・見つからない・回数の上限・ほか）にする |
| 読み方 | `github/github.ts` | リポジトリの読み方（`repoOf`）、取得の URL、応答の形を確かめて `Pr` にする純粋な関数（`parsePulls`）、失敗の分け方（`failOf`） |
| トークン | `github/token.ts` | この端末の保存先（`lgd.rt:gh`）。設定（`cfg`）に入れないので、書き出し・読み込み・タブ間の写しに乗らない |
| 取り先 | `github/feed.ts` | 設定「データ」で 見本・GitHub を選び、リポジトリとトークンの版から取得のキーを作る（`useGithub`）。取れない理由の文面（`whyText`） |

- 見本（`status.ts` の `githubSource`）はそのまま残し、GitHub から取っている間は見本の取得を止める（キーを空にする）。
- 取った PR は端末に残さない（6章の天気と違う。非公開のリポジトリの題名を残さないため）。

## 8. 外部の取り先（P4d RSS、2026-12-17）

6章と同じ共通の仕組みに載せる。決まりの一覧は [p4](./p4.md)「P4d RSS」、中継は [relay/README.md](../../relay/README.md)。

| 層 | 場所 | 中身 |
| --- | --- | --- |
| 中継 | `relay/src/relay.ts` | Cloudflare Workers（同梱、各自がデプロイ）。許すオリジン・公開のホストだけ・リダイレクトの確かめ・大きさと時間の上限・フィードだけ。どの応答にも印 `x-lgd-relay` |
| 取得の境界 | `rss/adapter.ts` | `fetch` はここだけ（G3）。フィードごとに中継へ頼み、印で中継の失敗（許していない・つながらない）とフィードごとの失敗を分ける |
| 読み方 | `rss/xml.ts` | 依存なしのフィードの読み方（`parseFeedXml`）、文字コード（`decodeFeed`）、経過の書き方（`agoText`）。純粋な関数 |
| 購読するフィード | `rss/subs.ts`・`rss/data.ts` | 記録 `subs` の行の追加・変更・削除、取りに行くフィード（`liveSubs`）、中継に頼む URL（`relayFeedUrl`） |
| 取り先 | `rss/feed.ts` | 設定「データ」で 見本・中継 を選び、中継の URL とフィードから取得のキーを作る（`useRss`）。取れない理由の文面（`whyText`・`feedFailText`） |

- 見本（`status.ts` の `rssSource`）はそのまま残し、中継から取っている間は見本の取得を止める（キーを空にする）。
- 取ったフィードは端末に残さない（7章の GitHub と同じ）。購読するフィードの一覧は記録（書き出しに入る）、中継の URL は設定の `dest`（読み込まない）。

