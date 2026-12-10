# データの取り口（フィード）と表示部品の分け方

利用者の決定（2026-12-03）で、次の 2 つが決まった。

- メーターは、端末の状態を読む**ステータス表示**のウィジェットにする。
- 「メーターの見せ方は使うが、取り先が違う」ウィジェットが出てくる前提で、スキーマと取り込み方を設計する。

この文書はその設計である。棒・折れ線・円・ヒートマップのデータの入れ方は P4 で決め、同じ形に載せる（4章）。

コードは次の 4 つのファイル。

- `src/widgets/shared/feed.ts`（形と `useFeed`）
- `src/widgets/shared/meter.ts`・`MeterView.vue`（メーターの表示部品）
- `src/widgets/meter/device.ts`（端末の取り先）

## 1. 考え方：見せ方と取り先を分ける

```text
取り先（Feed）                 読み取りの結果（Reading）        表示部品（View）
device.battery ─┐
device.storage ─┼─ useFeed ──▶ { state, value?, note? } ──▶ MeterView（行ごと）
widget.todo    ─┘                                          （P4: BarView・LineView・…）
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

## 5. P4 でグラフに載せるとき（予定）

この設計を前提に、グラフも同じ流れで作る。

1. 値の形を足す。
   - 棒・折れ線は `Series = { points: { label: string; v: number }[] }`。
   - 円・ドーナツは `Parts = { items: { label: string; v: number }[] }`。
   - ヒートマップは `Grid = { levels: number[] }`。
2. 今の `charts.ts` の計算（`barCols`・`lineD`・`donutOf`・`heatLevels`）を、**値の形を受け取る純粋な関数**のまま表示部品（`BarView` など）へ移す。
3. ウィジェットはフィードを選ぶだけにする。

| 取り先 | 形 |
| --- | --- |
| 手入力（`manual`） | 設定の項目かウィジェットの記録（`WidgetDataDef`） |
| 表ウィジェットから（`widget`） | 表の記録の範囲を読む。表の中にグラフを置く形も含む |
| 外部（`external`） | `adapter.ts` の境界。共通の取得は `shared/source.ts` |

- 利用者の見立てでは、データ表示の 5 種は単独のウィジェットより、**ほかのウィジェットの部品（行）**として使われることが多い。表ウィジェットに入れて表示する形も考えられる。
- そのため P4 では、表示部品を**ウィジェットの外でも使える部品**として置く。
- 単独のウィジェット（今の 6 種）は、その部品とフィードを組み合わせた薄い殻にする。
