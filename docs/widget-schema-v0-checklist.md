# Widget schema v0 — 照合表と後続エージェントへの引継ぎ

作成日: 2026-11-19。対象: [設計案](./widget-schema-v0.md) と [三つの定義例](./widget-schema-v0-examples.md)。

## 0. デザイン提供後の扱い（2026-11-23、2026-11-24・2026-11-27 改訂）

新しいプロトタイプが `design/claude-design/` に提供された。照合の結果は [設計案 §0](./widget-schema-v0.md#0-デザインとの照合による改訂2026-11-23) の改訂 R1〜R16（R14〜R16 は 2026-11-27、PR #23 の利用者の決定: 実行の分類と実行管理、共通の通知と人前では隠す、打刻のセッション）。**ブラウザの画面とデータは `design/` と `docs/lgd/` の資料が正本**で（[設計案の「正本と適用範囲」](./widget-schema-v0.md)）、受け入れ条件 V01〜V15 は下の対応表で扱う。実装の進め方と合格の決め方は [開発フロー](./lgd/development-flow.md)（再現度テスト SSIM ≥ 0.95・差分画素率 ≤ 5% と、それとは別の**機能・データのゲート**）、PR #22 のレビュー対応は [レビュー対応のフロー](./lgd/review-flow.md)。

扱いの区分: **現行要件**＝今の実装（P0〜P2）で満たす。**廃止**＝デザインで不要になった。**P3**／**P4**＝その段階で扱う（[開発フロー 2章](./lgd/development-flow.md)）。「テスト」の列は、確かめるテストの場所と状態（既存／この PR で対応中／未作成）。テストが無いものを合格扱いにしない。

| ID | 扱い | 今の要件（正本・改訂） | テスト（場所・状態） |
| --- | --- | --- | --- |
| V01 | 廃止（R1）→ 現行要件に置き換え | ページ単一表示は無い。`pg` の種類だけ大きさに「全画面」が出る。全画面は置いた1個の大きさで、`pgW[配置ID]` が真の配置だけが1画面を占め、ボードのほかのウィジェットの後ろに並ぶ（仕様書 2章「全画面ウィジェット」、実装ガイド 7.4）。種類ごとの分岐を作らない | `src/app/layout/layout.test.ts`「gives a full-screen clock its own screen after the board」（既存）。`pg: true` の配置1個だけを全画面にする fixture（review #5、この PR で対応中）。再現度 `fullscreen-clock`（既存） |
| V02 | 現行要件（保存の形）＋ P3（UI） | 種類 ID と配置 ID を分け、同じ種類の2個（`links` と `links#2`）は設定と記録が混ざらずに保存・書き出し・復元される。`multi: false` の種類は2個目を作れない。記録の共有は既定で独立、設定の「記録」で明示して選んだときだけ（メモ・カウンター・ハビット・クイックリンク、P3e。R6、実装ガイド 7.4・7.6）。view ごとの draft と競合は廃止（R7）。複数置く UI（「ここにも置く」）は P3e | `src/app/store/store.test.ts` の非 UI fixture（同じ種類の2区画の往復、`multi: false` の拒否。review #5）。P3e: `src/app/store/multi.test.ts`、e2e `e2e/multi.spec.ts`（2つ目を置く・名前・記録の選択・再読み込み・外した配置を戻す） |
| V03 | 現行要件（R4） | 位置を固定・大きさを固定を別々に切り替えられる。固定した位置は保存値を変えずに、入らない画面ではその画面だけ空き場所に並べる。全画面のときは位置を固定できない | `src/app/layout/layout.test.ts`「places pinned widgets first at their saved cell」「keeps the saved pin and reflows when it does not fit」、`src/app/store/sheets.test.ts`「size respects min/max and the lock」「pins at the current position」、`src/app/store/overlays.test.ts`「toggles pin and size lock and closes」（既存） |
| V04 | 現行要件 | ほかの配置の移動・並べ直し・画面幅の変更で、固定した配置の保存値を変えない。端末に収まらないときは表示だけ縮める（仕様書 2章） | `src/app/layout/layout.test.ts`「clamps saved sizes to the registry limits」「spreads one board over several screens on a phone」（既存）。再現度の mobile シナリオ（既存） |
| V05 | 現行要件（R3） | 外す→一覧から追加し直すと設定と記録が残っている（未配置）。人前では隠すの既定は登録の `priv`（`vd` とは独立）。隠している間は通常・前面表示・全画面・状態の覆い・1×1 の知らせのどれでも中身・読み上げ・知らせを出さない（仕様書 3章「人前では隠す」） | `e2e/dashboard.spec.ts`「removing a widget from the board can be undone from the toast」、`src/app/store/overlays.test.ts`「removes from the board with an undo toast」（既存）。`vd` と `priv` が独立した fixture、1×1 の失敗・空＋隠す、通常→全画面＋隠す（review #6、この PR で対応中） |
| V06 | 現行要件（R5） | 段階表示の境目（マス数）で段が足される／消える。出ていない段の要素とデータ取得が無い。未配置・表示中でない画面では基本の段も更新しない（仕様書 3章「大きさで中身が増えるウィジェット」） | `src/widgets/weather/weather.test.ts`「weatherTiers」「fetches each tier once, the first time it is needed」「data kept after shrinking is not shown」（既存）。表示中の画面だけ更新する fixture（review #7、この PR で対応中） |
| V07 | 現行要件（テンプレートは廃止、R5） | 大きさ・テーマを変えても入力中の内容と実行が保たれ、再実行しない | 未作成。入力・実行を持つウィジェット（P2a 以降）の分類ごとに単体テストか e2e を足す |
| V08 | 現行要件（表示は R10）＋ P4（実 API） | 外部の情報を使うウィジェットは5状態（通常・読み込み中・更新中・空・失敗）と接続の点。空と失敗を区別し、オフラインでは前回の内容を残す。P4 までは見本・模擬データで、接続の点で見本であることを示す | `src/widgets/weather/weather.test.ts`「states (仕様書 3章「状態」)」（既存）。P4b（天気・傘）: 不正応答は `forecast.test.ts`「Open-Meteo の応答を読む」、取得の失敗・前回の内容・offline は `feed.test.ts` と `e2e/weather.spec.ts`。GitHub PR・RSS は P4c・P4d |
| V09 | 現行要件（模擬の範囲・期限、R14）＋ P4（実 API・認証） | 地域・単位の変更後に古い応答で上書きしない、認証の失効で表示を止める（§7 の要求世代は有効）。模擬の範囲では古い非同期応答を捨てることを確かめる。**期限の古い callback**（Dashboard の `Scheduler`）は、同じ key の入れ直し・取り消しと実行 ID（`rid`）の見比べで捨て、一時停止・リセット・始め直しの後に古い期限で完了しない。要求実行（`run: 'request'`）の遅れて届いた結果も実行 ID で捨てる（取り決め `RequestPhase`） | `src/widgets/weather/tiers.test.ts`（古い応答、既存）。`src/app/runtime/scheduler.test.ts`「a new deadline for the same key or a cancel makes the old callback stale」「a callback that replaces another due deadline of the same round stops it」、`src/app/runtime/runtime.test.ts`「一時停止・リセット: 古い期限の callback は何もしない…」（既存）。要求実行の結果の破棄は P2d（未作成）。認証・キャッシュは P4（未作成） |
| V10 | 現行要件（draft の離脱 UI は廃止 R7、寿命は R14） | **表示更新**（`refresh`）は、画面の切り替え・未配置・タブが裏の間は更新・描き直しをせず、unmount で部品の timer を止め、表示されたときに追いつく（古ければ「更新中」を経て差し替える）。**継続実行・監視**（`run: 'continuous'`・`'watch'`）は、外す・置き場所の変更・画面の移動・前面表示・unmount・一時利用を閉じる、で止めない（Dashboard の実行管理が持つ）。期限の timer は一番早い期限に1本で、期限が無くなる・配置が並びから消える・Dashboard が止まると放す。実行状態は保存せず、再読み込みで消える。設定と記録は保たれる | `src/app/store/visibility.test.ts`、`src/widgets/weather/tiers.test.ts`（既存）。`src/app/runtime/scheduler.test.ts`「one timer for the earliest deadline; released when nothing is left」、`src/app/runtime/runtime.test.ts`「実行管理の基本」（未配置・並びから消える・止める・保存しない）、アラーム・ポモドーロの「置き場所の変更・画面の移動…」「一時利用で始めて閉じても…」「再読み込み…」、ストップウォッチの「0.1 秒の描き直しは…表示中で・タブが前にあるときだけ」（既存）。`e2e/time-widgets.spec.ts`「実行管理（Dashboard が持つ。配置・表示と分ける）」（既存） |
| V11 | 現行要件（R11・R15） | ウィジェット内の知らせは置き場所を原因で決め、1×1 ではトースト。再描画のたびや定期更新の失敗で知らせを連発しない。**通知は共通の `notify()`**: 登録の `perm: ['notify']` の種類だけ、通知の設定（`tg` の `notify`）がオフなら出さない、同じ key は1度だけ、トーストは必ずでブラウザの通知はタブが裏で許可済みのときだけ、人前では隠している間は伏せた共通の文（中身・名前・時刻なし）。許可のお願いは明示の操作から `askNotify()`、共通の枠が `notifyCover()` で出し、断られても実行は続く。許可の状態は保存しない | `e2e/privacy-pending.spec.ts`（1×1 の知らせ＋隠す、既存）。`src/app/runtime/notify.test.ts`（通知の設定・許可の状態・出し分け・人前では隠す・重複の防止・許可のお願い、既存）、`src/app/runtime/runtime.test.ts` のアラーム・ポモドーロの「人前では隠す…」「許可のお願い…」、`src/app/registry/registry.test.ts`「every kind with perm notify can wait for the permission…」、`e2e/time-widgets.spec.ts` のアラーム・ポモドーロの許可と隠す・設定パネルの一文（既存）。定期更新の失敗で連発しないことの確認は、更新を持つ分類（P2c）の前に足す（未作成） |
| V12 | P2d（UI）＋ P4（実行方式は #16）。分類と取り決めは現行要件（R14） | 登録の `run: 'request'`（スクリプト・画像変換・翻訳・AIチャット）。実行は明示的な Run だけで、表示・配置・mount・読み込み・再接続で Run しない。終了・失敗・取消・上限（期限で持つ）で止め、取消・やり直しで実行 ID を変えて古い結果を捨てる（`RequestPhase`、`src/app/runtime/runtime.ts`）。停止を確かめてから停止済みを出す。スクリプトの実行結果は保存しない（実装ガイド 6章） | `src/app/registry/registry.test.ts`「every kind has a class…」（要求実行の4種、既存）。実処理・上限・取消の単体テストと e2e は P2d（未作成）。実行環境は #16 |
| V13 | 現行要件（R8）。v0 データの移行は廃止 | 書き出し→読み込みの往復。知らない項目は捨て、足りない項目は既定値。封筒と区画の版（`v`/`dv`）を反映前にすべて検証し、未来の版・不正な封筒・移行の失敗では何も変えず、既存の記録と保存 bytes を保つ。読み込みは元に戻せる | `src/app/store/store.test.ts`「exports and re-imports with validation」「restores saved sections through sanitize」（既存）。版・負 fixture・保存 bytes の維持・別の区画を消さない（review #1・#2・#4）、読み込みの元に戻す（review #3）（この PR で対応中） |
| V14 | 現行要件 | ライト・ダーク、キーボード、タッチ、動きを減らす。必須の知らせ・止める・確認を隠さない | 再現度テスト（light/dark × desktop/mobile、既存）、`e2e/dashboard.spec.ts`（Chromium、既存）。**WebKit と実機 Safari は未確認**で、結果は別に記録する（[開発フロー 5章](./lgd/development-flow.md)） |
| V15 | 廃止（R1・R9） | 単一ページの参照・三択の削除は無い。外す・ボードの削除はトーストの「元に戻す」で戻す。「初期状態に戻す」は最初の7個の配置に戻すだけで記録を消さない | `src/app/store/sheets.test.ts`「deleting a board unplaces its widgets and renumbers」「minimal preset keeps only the starter set on board 1」、`e2e/dashboard.spec.ts`「removing a widget …」（既存） |

1〜5章は v0 設計 PR の経緯として残す。そこに出てくる placement / instance / `standalone:<kind>` / view ごとの draft / 削除の三択 / revision は、ブラウザの画面とデータには適用しない（上の表と設計案 §0 が優先する）。

## 1. 目的・対象・現在地

**目的:** 新しい Claude Design の画面を、共通設定と Parts / Shell / controller / 保存の責務へ無理なく対応付ける。画面に必要なものを見て v0 を調整し、その後の実装単位・受け入れ条件を決める。

**今回の対象:** ウィジェット種別、共通操作、部品構成、サイズ別表示、通信状態、通知・スクリプトの境界、ファイルの役割、実装前の確認条件。

**対象外:** プロダクトコードの追加、DB 移行、フレームワーク変更、API 契約・課金、スクリプト実行基盤の選定、第三者プラグイン、デプロイ。既存 [#16](https://github.com/clockcrockwork/Tool-Dashboard/issues/16) / [#18](https://github.com/clockcrockwork/Tool-Dashboard/issues/18) を重複して立て直さない。Vue 3 + Vite + TypeScript は確定済み。比較 [#17](https://github.com/clockcrockwork/Tool-Dashboard/issues/17) は not planned で終了しており、待ち条件へ戻さない。

| 確度 | 内容 |
| --- | --- |
| 会話で確認済み | ページ／ツール／両対応、サイズ変更、位置・サイズ固定、表示、部品構成、サイズ別内容、接続先、オフライン・空・エラー、通知・処理を設計へ含める |
| repo で確認済み | 四層契約、配置と設定の分離、現行コードの限られた配置・画面・型。確認 commit は設計案冒頭 |
| 今回の設計案 | ページ本文の単一配置、独立ロック、構成参照、状態の独立した軸、view の寿命。コードへまだ接続していない |
| 仮置き | 例示の CSS px 閾値、天気の15分鮮度・セッションキャッシュ、ページ本文という解釈 |
| 未確認 | 新しい HTML、実画面の制約、実操作、API、sandbox 性能・安全性、実機表示 |

## 2. 設計資料としての受け入れ条件

これは**設計 PR の完了条件**。次節の UI・runtime 条件と分ける。

- [ ] 既存正本と現在のソースを読んで、実装済み／提案／仮定を区別している。
- [ ] kind / placementId / instanceId / viewId / targetRef と設定の所有者を混同していない。
- [ ] ユーザーが挙げた要件を、所有者・宣言する場所・確認条件へ対応付けている。
- [ ] 時計・天気・スクリプトの三例が同じ責務と部品体系で記述できる。
- [ ] JSON 例は構文が正しく、部品参照・required・バリアント既定・サイズの整合を確認している。
- [ ] 文書リンク、Markdown の構造、差分の空白、変更対象が文書のみであることを確認している。
- [ ] 独立レビューで既存契約との衝突・実装計画を妨げる不足を確認し、対応結果を記録している。

チェック結果は PR に実際の証拠を記録する。このページを置いたこと自体で自動的に完了にはしない。

## 3. 新しいプロトタイプ／実装の受け入れ条件

下表は v0 時点の条件で、**すべて未検証**のまま残す（今の扱いとテストの場所は 0章の表）。HTML を読むだけで処理・保存・実機動作の PASS にしない。「prototype」は視覚・操作の検証、「implementation」は本番コードでの検証を指す。

| ID | 観点と試し方 | 期待する結果 | 必要な証拠 |
| --- | --- | --- | --- |
| V01 | tool-only / page-only / 両対応を登録し、配置候補とページ単一枠を選ぶ | 未対応の表示は選べない。single は最大一件で、未配置は null を明示。直接 standalone と既存 instance の拡大を区別 | prototype の導線＋implementation の参照検証 |
| V02 | 同じ kind を別設定で二つ配置し、同一 instance を参照する別 view も開く | 別設定は独立。共有設定でも draft は独立し、競合時に上書きしない | implementation の保存・view・競合確認 |
| V03 | 位置固定のみ、サイズ固定のみ、両固定、リサイズ非対応を試す | 操作の許可が独立。位置固定時のサイズ変更で基準位置を動かさない | prototype の操作と無効状態＋implementation |
| V04 | 隣接する配置を移動・自動整列し、画面幅も変える | 固定配置の保存位置・サイズを巻き添え変更しない。狭い画面でも操作可能 | implementation の layout 差分＋表示確認 |
| V05 | ボード／single の配置を非表示→再表示 | 参照・設定・データを保持し、管理導線で戻せる。削除と混同しない | prototype＋保存の前後比較 |
| V06 | 各例を小・大・境界寸法・高さ不足で表示 | 最初の一致／既定が決定的。内容領域の寸法で切替。必須操作へ到達可能 | prototype、将来の Storybook、keyboard/touch |
| V07 | 不完全な入力、dirty draft、実行中にサイズ・テーマ・テンプレートを変える | 入力と実行 ID を維持、再実行なし、フォーカスを適切に引き継ぐ | prototype の入力操作＋implementation の実行回数 |
| V08 | 天気 W1〜W8 と、初回失敗・不正応答・未取得 offline を試す | empty と失敗を区別。stale＋更新失敗＋offline を併記し、更新成功で解消 | prototype の状態切替＋adapter/controller fixture |
| V09 | 天気の地域・単位を変更し、旧要求を遅く完了させる。同一 key の競合・認証sourceの権限失効も試す | 新しい対象や共有キャッシュを旧値で上書きしない。失効時は表示を止め、古い応答を再格納しない | implementation の要求・認可世代とキャッシュ確認 |
| V10 | ページ切替／非表示／再表示を繰り返す。dirty・実行中も含める | 無断で入力を捨てず、破棄時に専有資源を解放。共有購読は他 view を維持 | prototype の離脱導線＋implementation の解放確認 |
| V11 | 一つの更新失敗を何度も再描画し、複数 view で同じ更新を受ける | feedback は維持、通知は重複しない。再読込みイベントで書込みを起動しない | implementation のイベント数・意図確認 |
| V12 | script の Run→Stop→再実行と古い応答を試す | 停止を確認してから停止済み表示。古い結果の上書き・import時の自動実行なし | prototype UI、実行自体は #16 の検証 |
| V13 | 旧配置を復元し、新しい lock / visible を含めて export→import。未知版も投入 | 版・移行が明示され、未知データを原文保持。revision と削除の三択を維持 | implementation の移行・往復・失敗 fixture |
| V14 | compact / page、ライト／ダーク、keyboard、touch、reduced motion | 必須 feedback / Stop / 確認を隠さず、focus・可読性を確保 | Storybook/Playwright と、Windows Chrome / 実機 iPhone Safari の結果を別記 |
| V15 | single の最後の配置を三択で削除・別ページへ移動し、export→import。処理中の競合・失敗も試す | ページを保持し、成功時だけ参照を null にする。所属変更はローカルで一体保存し、失敗時に参照切れを作らない。未知の参照切れ import は保全 | prototype の空ページ＋implementation の transaction・revision・往復確認 |

将来のブラウザ実行は、シミュレートした WebKit と実機 Safari を区別して記録する。実行基盤未実装の stub では V12 の UI 部分だけを確認できる。offline 表示が成功しても、オフライン初回起動や権限隔離を証明したことにはならない。

## 4. HTML が共有されたら行う手順

1. 提供された版とファイルを固定し、現行 repo / AGENTS.md / CLAUDE.md / 関連 PR を再確認する。2025年の prototype.jsx へ読み替えない。
2. 各画面を **Shell / ツール内容 / 設定 / 状態表示 / 操作** に分類する。個別 DOM をすべて新しい Part にする必要はない。
3. ページ単一とボード配置の意味、配置単位、サイズ別の必須内容を V01 / V03 / V06 で照合する。
4. 時計・天気・スクリプトに例を当て、V05 / V07 / V08 / V10 / V12 の不足状態を一覧にする。HTML にある表示と、まだ必要な表示を区別する。
5. 差分を「共通スキーマ」「ツール固有」「ホスト」「#16・#18 の別課題」へ振り分け、v0 の最小修正と実装 AC に変換する。

Claude Design には構成・状態・操作だけを渡す。API・Worker・DB・フレームワークの実装を要求せず、Design Pattern Gallery に状態を整理する。Storybook は実コンポーネントを作る工程で設ける。

## 5. 実装前の優先順位・判断を戻す条件

優先順は **新 HTML との照合 → 共通表示・配置契約の最小修正 → 最初の実装単位と移行条件の確定**。その後に既存の品質ゲートでコードを進める。現行コードにない全フィールドを一括実装する計画にはしない。

次の場合は既存の確定仕様を勝手に変更しない。

- 「ページ」が複数ツールを合成する別種の画面だった場合や、利用者が任意の部品・処理を組み立てる編集機能を必要とする場合。
- 表示変更のために配置・設定の所有者、削除の三択、未知データの保全を変えなければならない場合。
- 非表示中・アプリ終了後のスクリプト継続、Push、常時通信、永続キャッシュが必要になり、実行寿命・保存範囲が変わる場合。
- フレームワーク移行、未選定 API の課金／認証、remote access、MCP 公開範囲を新たに決める必要がある場合。

通常の閾値・余白・命名など、確定要件を変えない調整は根拠を記録して進めてよい。
