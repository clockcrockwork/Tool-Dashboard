# 引き継ぎ書（現在地・進め方・次にやること）

最終更新: 2026-12-24（P5c α版の準備まで済み、次は α版を置いて実機で確かめる）。この文書だけ読めば、続きから着手できるようにしてある。細かな決まりはリンク先が正本で、ここは**地図と TODO**。

## 0. 30秒で

- 作っているもの: Claude Design のプロトタイプ「リキッドグラス・ツールダッシュボード」を、Vue 3 + Vite + TypeScript で本実装する。見た目は**プロトタイプの初期状態をそのまま**（画面ごとに SSIM ≥ 0.95 かつ差分率 ≤ 5%）。
- **全51種が実装済み**（P0・P1・P2a〜P2f）。課題 #30（何も起きなければ何もしない）の計測と直しも済み（[idle](./idle.md)）。P3（仕上げ）は6段階に分けて P3a（タブ）・P3d（大きな記録）・P3b（戻る操作・`<dialog>`）・P3c（PWA）・P3e（複数置く）・P3f-1（直書きの style をクラスとトークンへ）・P3f-2（メニューとツールチップの popover、左右の切り欠き、重なりの順のトークン）まで済み（[p3](./p3.md)）。P4（外部とつなぐ）は 7 段階に分けた（[p4](./p4.md)）。
- PR は段階ごとに**積み重ね**（下の PR の上に次の PR）。2026-12-09 の利用者の決定で、#21 から依存の順に、差分・レビュー・最新の CI・CodeQL の結果を確かめて**マージ**する（PR ごとの承認は不要。マージコミットで、ベースを main に付け替えてから）。保護ルールは bypass せず、設定を直して通す。#24 は別の独立した変更として扱う。
- 次に着手: **α版を置いて、実機で確かめる**。置く手順は [deploy](./deploy.md)（最初のつなぎ込みは利用者）、確かめることは [alpha-test](./alpha-test.md)。P5（[p5](./p5.md)）は P5a 整理（#54）・P5b 見た目の保留の解除（#55）・P5c α版の準備（#56）・スマホの通知まで済み。結果が来たら直し、[development-flow](./development-flow.md)「公開の条件の記録」の「未確認」を書き換える。レビューから来た Issue は、急ぎのものを実機テストの前に直し、優先度の低いものは保留、要件と合わないものは理由を書いて閉じる（利用者の決定 2026-12-24）。始める前に `npm run check` が通ることを確かめる。見た目の CSS は直書きしない（S10、[development-flow](./development-flow.md)「見た目の正本としての CSS」）。

## 1. PR の積み重ね（現在地）

2026-12-10: #21〜#33 は依存順に main へマージ済み（CI・CodeQL・レビューを確かめてから、merge コミットで）。続けて #24（別の変更）と #36（P3d）もマージした。そのあと依存をすべて最新にした（Dependabot の警告 0・`npm audit` 0。最新にしなかった `typescript` 7 と `@types/node` 26 の理由は [deferred](./deferred.md)「依存の更新で、最新にしなかったもの」）。下の表のベースは、マージ前の積み重ね。

| PR | 段階 | ブランチ（ベース） | 中身 | 最後に確かめたゲート |
| --- | --- | --- | --- | --- |
| #21 | 資料 | `docs/widget-schema-v0`（main） | widget schema v0（§0 の改訂が本文より優先） | — |
| #22 | P0・P1 | `feat/liquid-glass-dashboard`（#21） | 土台・最初の7種・Storybook・Design Pattern Gallery・再現度テスト。レビュー #1〜#9 対応済み（[review-flow](./review-flow.md)） | 再現度 48/48（P0） |
| #23 | P2a 時間 | `feat/lgd-p2a-time`（#22） | 世界時計・アラーム・ポモドーロ・ストップウォッチ・カウントダウン・タイムログ・打刻・タイムスケジュール。**実行管理・共通の通知・許可のお願い**の基盤 | 単体 385・契約 29 |
| #25 | P2b 予定と記録 | `feat/lgd-p2b-records`（#23） | 予定・月間・週間・ハビット・カウンター・録音・スケッチ | 単体 491・e2e 83・再現度 84/84 |
| #26 | P2c 情報 | `feat/lgd-p2c-info`（#25） | 日の出・日の入り・RSS・GitHub PR・今日は何の日・名言 | 単体 551・e2e 103・再現度 106/106 |
| #27 | P2d-1 道具 | `feat/lgd-p2d1-tools`（#26） | 電卓・割り勘・税込税抜・単位換算・パスワード・カラーピッカー・サイコロ・クリップボード・トースト・スライド・ミュージック・環境音 | 単体 651・e2e 127・再現度 134/134 |
| #28 | P2d-2 道具 | `feat/lgd-p2d2-tools`（#27） | 表・スクリプト・画像変換・受け渡し。未読バッジ・タブの「(N)」 | 単体 724・e2e 149・再現度 172/172 |
| #29 | P2e ローカルAI | `feat/lgd-p2e-ai`（#28） | 翻訳・AIチャット・AI の境界。自動の決まり（[rules](./rules.md)）とこの引き継ぎ書の最初の版 | 単体 773・e2e 164・再現度 202/202 |
| #31 | P2f データ表示 | `feat/lgd-p2f-data`（#29） | 棒・折れ線・円・ドーナツ・ヒートマップ（見本の値）・メーター（端末の状態を読む）。**データの取り口（フィード）**の設計（[data-feeds](./data-feeds.md)）。未実装の種類の「準備中」を開発用の `?lgd-pending=` で確かめる仕組み | 単体 785・e2e 168・再現度 208/208 |

| #32 | #30 何も起きなければ何もしない | `feat/lgd-idle-30`（#31） | 待っている間・1つを操作したとき・開け閉めの繰り返しを計測（`e2e/idle.spec.ts`）。毎秒の無駄な描き直し（14種と閉じたシート）と 1.2 秒の見回りを直した。`useShownBy`・G5 | 単体 788・e2e 182・再現度 208/208 |
| #33 | P3a タブ | `feat/lgd-p3a-tabs`（#32） | タブ間の同期（storage イベント、保存先の今の値を読む、書き戻さない、全体の区画は書く前に取り込む、履歴は他のタブの変更の上に置き直す）と担当のタブ（Web Locks、閉じたら引き継ぐ、前面に来たタブが引き取る）。P3 の分け方（[p3](./p3.md)） | 単体 906・e2e 220（10 は対象外で飛ばす）・再現度 208/208（2026-12-09、保存の問題の表示のあと） |
| #36 | P3d 大きな記録 | `feat/lgd-p3d-records`（main） | IndexedDB の記録のタブ間の同期（BroadcastChannel、書き戻さない）、書き出し・読み込みへの追加（`records`、`WIDGET_RECORDS`）、読み込む前の状態の1世代（再読み込みのあとも「読み込む前に戻す」）、書けなかった記録を保存の問題の帯に出す（[p3](./p3.md)） | 単体 969・e2e 228（Chromium、10 は対象外。2026-12-10、2回目のレビュー対応のあと）・WebKit 80（37 は対象外、12-09）・再現度 208/208（12-09） |

- 手元の e2e は Chromium（デスクトップ・スマホ）。CI（`.github/workflows/check.yml`）は 2026-12-09 から**ベースを問わずすべての PR で**回り、WebKit（スマホ）も含む。積み重ねの PR で初めて回したとき（2026-12-09）に落ちた e2e（WebKit に Notification が無い・クリップボードの許可を与えられない・遅さで時計が進む、Chromium の headless shell がマイクを断る）は直し、CI と同じ実行で 298 件通過（WebKit は 78 件通過・37 件は対象外）。Chromium は完全版（`channel: 'chromium'`）で回す。P3c から、e2e は本番のビルドも作って `e2e/support/prod-server.mjs`（:4191〜4194）で出し、Service Worker と本番だけの確かめ（`pwa.spec.ts`・`production.spec.ts`）をそれに対して回す。**実機の Safari は未確認**。
- 既知の不安定: #23・#25 のアラームの e2e（ページの時計が 07:00 を過ぎる）と、契約テストの型つき lint の 5 秒切れ。どちらも #26 で直っていて、上に積んだ PR では出ない。
- 下の PR を直したら、**上の PR へ順に merge**（`git merge --no-edit <下のブランチ>`）してゲートを回し、push する。rebase・force push はしない。

## 2. 進め方（1段階＝1PR）

1. 下の PR のブランチから新しいブランチを作る（`git worktree add -b feat/lgd-p2f-data .worktrees/p2f feat/lgd-p2e-ai`、`npm ci`）。`node_modules` をシンボリックリンクで共有しない（フォントが 403 になり再現度が測れない）。
2. 正本を読む（3章）→ 種類ごとに `src/widgets/<種類>/` を作る（スキル `lgd-add-widget`）。
3. Storybook のストーリー、再現度テストのシナリオと**プロトタイプからの基準画像**（スキル `lgd-vrt`）、単体テスト、e2e を足す。
4. プロトタイプと変えた所は [deferred.md](./deferred.md) に理由つきで書く。schema v0 と食い違ったら**デザインを優先**し、schema 側の §0 の表に理由つきで行を足す。
5. ゲート（5章）を全部通す → コミット（末尾2行の決まり、6章）→ push → draft PR（ベースは下の PR のブランチ）。
6. 利用者に決めてもらうことは「要判断」として PR の説明と報告に分けて書く。決まったら同じ PR に積む。

各段階のゴール（共通の完了条件、[development-flow](./development-flow.md) 5章）:
- その段階の全種類が登録・実装・ストーリー・シナリオを持つ（`npm run rules` の S2 が落とす）。
- 再現度テストが全シナリオ合格。覆い隠しは最小で、理由を [vrt.md](./vrt.md) に書く。
- 記録を持つ種類は、保存する・しない・壊れた記録・未来の版のテストがある（`saved.test.ts` と種類のテスト）。
- 見本・模擬は本物に見せない（送れた・ダウンロードした・答えた、と言わない）。

## 3. どこに何があるか

### 正本（決めごとの元）

| 知りたいこと | 正本 | 場所 |
| --- | --- | --- |
| 何をするか（振る舞い） | 仕様書 | `design/claude-design/Spec.dc.html`（データ表示は「データ表示」の節） |
| 値・保存・作りの土台 | 実装ガイド | `design/claude-design/Impl.dc.html`（6章 保存する・しない、7章 保存と実行、8章 描画、9章 トークン） |
| 部品の見た目と状態 | 部品シート | `design/claude-design/Parts.dc.html` |
| 色・寸法・DOM | プロトタイプ | `design/claude-design/Main.dc.html`（CSS 10–685 行、マークアップ 686–2016 行、スクリプト 2017 行〜） |
| 決めたこと（レビュー #22） | レビュー対応 | [review-flow.md](./review-flow.md) |
| 決めたこと（実行・通知・打刻） | P2a の継続 | [p2a-followup.md](./p2a-followup.md) |
| プロトタイプと変えた所 | 一覧 | [deferred.md](./deferred.md) |
| 作り方の決まり | 開発フロー | [development-flow.md](./development-flow.md) 4章 |
| 自動の決まり | lint・構造チェック | [rules.md](./rules.md) |
| 旧スキーマとの差 | schema v0 §0（R1〜R18） | `docs/widget-schema-v0.md` |

### コード

| 場所 | 中身 |
| --- | --- |
| `src/app/registry/registry.ts` | 51種の登録（大きさ・設定の項目・`run`・`perm`・`states`・`refresh`・`keys`・`priv`） |
| `src/app/store/` | Dashboard（`store.ts`）、保存（`persist.ts`、区画 `lgd.v1:global` と `lgd.v1:w:<配置ID>`）、大きな記録（`records.ts`、IndexedDB）、コピー（`copy.ts`）、シート（`sheets.ts`） |
| `src/app/runtime/` | 実行管理（`runtime.ts`・`scheduler.ts`）、通知（`notify.ts`）、許可のお願い（`permission.ts`）、担当タブ（`owner.ts`、P3 まで stub） |
| `src/app/shell/` | 枠（`WidgetFrame.vue`）・下部バー・シート・メニュー・トースト・ダイアログ・案内 |
| `src/app/parts/` | 共通部品（`NumStepper`・`SegChoice`・`SwitchToggle`・`SelectButton`・`LineIcon` …） |
| `src/app/styles/` | `index.css`（入口。`dashboard.css` と `overrides.css` を `proto` 層に入れる）、`dashboard.css`（プロトタイプそのまま、**編集禁止**、S1 が落とす）、`overrides.css`（プロトタイプの CSS の上書き）、`parts.css`（共通の部品クラス `u-*`、層の外）。直書きの `style` は S10 が落とす |
| `src/widgets/<種類>/` | 部品（`*Widget.vue`）、記録（`data.ts`）、実行（`runner.ts`）、状態（`status.ts`）、外とつなぐ境界（`engine.ts`・`transport.ts`・`device.ts`・`adapter.ts`） |
| `src/widgets/index.ts` | `WIDGETS`・`WIDGET_DATA`・`WIDGET_RUNNERS` の登録 |
| `src/widgets/shared/` | 時刻（`time.ts`）、見本の取得（`source.ts`）、大きな記録（`record.ts`）、動きを減らす（`motion.ts`）。データの取り口 `feed.ts`（取り先と表示部品を分ける、[data-feeds](./data-feeds.md)）、メーターの表示部品 `MeterView.vue` |
| `src/gallery/` | Storybook のストーリー（`stories/`）と Design Pattern Gallery（`chapters/`） |
| `vrt/` | 再現度テスト（`scenarios.ts`、基準画像、比較） |
| `e2e/` | Playwright の操作テスト |
| `scripts/check-rules.mjs` | 構造チェック（S1〜S9） |
| `.claude/agents/`・`.claude/skills/` | 4層の役割（判定・テスト実施・ウィジェット・UI）とスキル `lgd-add-widget`・`lgd-vrt` |

## 4. TODO（次にやること、上から順）

### 4.1 P2f の確認（2026-12-03 に決定済み）

- **データ表示のデータの入れ方 → P4**。データ表示の5種は単独のウィジェットより、ほかのウィジェットの**部品（行）**として使われる見込み（表のウィジェットに入れて表示する形もありうる）。P4 では表示部品をウィジェットの外でも使える部品にし、フィード（手入力・表から・外から）を選ぶ形にする（[data-feeds](./data-feeds.md) 5章）。
- **メーター → 端末の状態を読むステータス表示**（済み）。見せ方（`shared/MeterView.vue`）と取り先（`Feed`、`meter/device.ts`）を分け、別の取り先でもメーターの見せ方を使えるようにした。ブラウザが読ませる範囲（電池・このサイトの保存領域・このページのメモリ）だけを読み、読めない環境は「—」。設計は [data-feeds](./data-feeds.md)。

### 4.2 #30 何も起きなければ何もしない（済み、2026-12-03）

- 計測・直したところ・残りは [idle](./idle.md)。待っている間に描き直すのは時計（秒）と自動で進むスライドだけになり、`e2e/idle.spec.ts` が合否にしている。
- 新しいウィジェットを足すときは、時刻を `useShownNow`／`useShownBy` から読む（G5 が止める）。描き直しの単位（秒・分・時・日）を、表示が実際に変わる単位に合わせる。
- 残り: WebKit・実機の Safari・本番のビルドでの計測、実機（Android の Chrome）での戻る操作（P3b、自動テストでは操作なしに積んだ履歴の飛ばしを再現できない）、実機での PWA（Android の Chrome・iPhone のホーム画面でのインストール、オフラインでの起動、アプリのバッジ。P3c）、重い変換・大量のデータ（P3・P4 で測れた所だけ）。

### 4.3 P3 本実装の仕上げ（6段階、[p3](./p3.md)）

- 段階ごとのゴールと順番は [p3](./p3.md) の表。1段階＝1PR で、前の PR の上に積む。
- **P3a タブ（済み）**: タブ間の同期と担当のタブ。
- **P3d 大きな記録（済み）**: IndexedDB の記録のタブ間の同期、書き出し・読み込みへの追加、読み込む前の状態の1世代、書けなかった記録を保存の問題の帯に出す（[p3](./p3.md)「P3d 大きな記録」）。
- P3b 戻る操作・`<dialog>` は済み（メニューとツールチップの popover は P3f へ回した、[p3](./p3.md)）。P3c PWA は済み（共有の受け口は P4、横向きの左右の切り欠きは P3f へ）。
- **P3e 複数置く（済み）**: 「ウィジェットを追加」の ＋（ここにも置く。外した配置を先に戻す）、名前（自動の番号＋設定で変えられる）、設定の「記録」で同じ種類の別の配置の記録を使う（共有できるのはメモ・カウンター・ハビット・クイックリンクだけ。利用者の決定 2026-12-13）、メモに送る・開く先の選択。記録・設定・実行状態の境界は [p3](./p3.md)「P3e 複数置く」。
- **P3f-1 直書きの style（済み）**: `.vue` の 588 か所と固定の値を含む `:style` をクラスとトークンへ。正本の CSS を `proto` 層に入れ、置き換え先のクラス（`parts.css` の `u-*`、各部品の `<style scoped>`）を層の外に置いて、直書きと同じ強さにした。全要素の計算済みスタイルが前と同じことを `vrt/style-diff.ts` で確かめた。直書きは S10 が落とす（[p3](./p3.md)「P3f-1」）。
- **P3f-2（済み）**: メニューとツールチップを、使えるブラウザでは popover で最前面に出し、anchor positioning で開いたボタンに CSS で付ける（使えないブラウザは JS の位置のまま）。横向きの左右の切り欠き、重なりの順のトークン（S11）（[p3](./p3.md)「P3f-2」）。

### 4.4 P4 外部とつなぐ（7段階、[p4](./p4.md)）

- 利用者の決定（2026-12-15）: 依存の少ない順に P4a〜P4g。中継（RSS・受け渡し）はこのリポジトリに Cloudflare Workers の小さな中継を同梱する。天気は Open-Meteo。GitHub のトークンは端末に保存し、書き出さない。2026-12-16: 天気・傘は設定で選んだらつなぎ、最後の予報は端末に残す。2026-12-17: RSS のフィードは設定で1行に1つ（仮に10まで）、中継の URL は RSS の設定ごと、記事の行は押すと開く、中継は許すオリジン＋制限。2026-12-21: スクリプトは iframe＋Worker、通信は止める、確認を押すまでは確かめていない。2026-12-22: 受け渡しは直接＋だめなら中継（24時間預かる）、ペアリングに確認の絵文字、鍵は組ごと、範囲は自分の端末＋共有の受け口。
- **P4a データ表示の入れ方（済み）**: 棒・折れ線・円・ヒートマップ・ドーナツの表示部品を外に出し、設定「データ」で見本・手入力・表を選ぶ（[data-feeds](./data-feeds.md) 5章）。
- **P4b 天気・傘（済み）**: 設定「データ」で Open-Meteo を選んだら取得。最後の予報を端末に残す（[p4](./p4.md)「P4b 天気・傘」）。
- **P4c GitHub PR（済み）**: 設定のリポジトリ（owner/repo）の PR を GitHub の REST API から取る。トークンは端末だけ（`lgd.rt:gh`、書き出さない）（[p4](./p4.md)「P4c GitHub PR」）。
- **P4d RSS（済み）**: 設定「データ」で中継を選び、中継の URL と購読するフィードを入れると、同梱の中継（`relay/`、Cloudflare Workers）を通してフィードを取る。URL が空なら「接続する」（[p4](./p4.md)「P4d RSS」、[relay/README.md](../../relay/README.md)）。
- **P4e スクリプトの実行環境（済み）**: 別の realm（sandbox の iframe＋Worker、CSP で通信を止める）で実行する `script/sandbox.ts`。確かめていないコード（読み込んだものなど）は中身を見せて「実行する」まで動かさず、Alt+数字の対象にしない（`script/trust.ts`、確かめたコードの SHA-256 は端末の `lgd.rt:scr`）（[p4](./p4.md)「P4e スクリプトの実行環境」）。
- **P4f ローカルAI（済み）**: GPU は WebLLM（自分で作る Worker `localai/real/gpu-worker.ts`）、CPU は wllama。モデルは Qwen3 の 0.6B・1.7B・4B を Hugging Face の版を固定した URL から（SRI・大きさで確かめる）。押すまで何も取りに行かない。オフライン・空き容量・保存の永続化・10分で解放・最初の一言・再読み込みの確認。AIの部品（約16MB）は PWA で先に取らない（[p4](./p4.md)「P4f ローカルAI」）。
- **P4g 受け渡し（済み、#53）**: ペアリング（6桁のコード・QR、ECDH、確認の絵文字）、組ごとの AES-GCM の鍵（取り出せない `CryptoKey`、IndexedDB `lgd-share`、書き出さない）、WebRTC の直接・だめなら同梱の中継（Durable Object の部屋、閉じていれば24時間預かる）、担当のタブだけがつなぐ、共有の受け口（Web Share Target）。近くの端末・LocalSend はあと（[p4](./p4.md)「P4g 受け渡し」、[relay/README.md](../../relay/README.md)）。
- 中身（もとの一覧）: 天気 API・GitHub・RSS の中継（`adapter.ts` の境界は済み）、**データ表示のデータの入れ方**（[data-feeds](./data-feeds.md) 5章の形で。表示部品を部品として外に出す）、受け渡しの中継と WebRTC（`share/transport.ts`）、ローカルAI の実エンジン WebLLM / wllama（`localai/engine.ts`。保存の永続化・空き容量・整合性・10分で解放・オフライン・「答えは間違うことがあります」・Worker・COOP/COEP は P4 で）、スクリプトの実行環境（#16、`script/engine.ts`）。

### 4.5 P5 α版の準備（3段階、[p5](./p5.md)）

- 利用者の決定（2026-12-23）: 整理とデザインの保留の解除をして、α版として機能の確認と実際に使うテストができる状態にする。α版は Cloudflare Pages に置く。バッジは赤系、スマホの受け取りの帯は下部バーの上、主役と脇役の差は B 少し沈める（検索・クイックリンク。値は [p5](./p5.md)）。
- **P5a 整理（済み、#54）**: 依存を最新に、e2e と再現度テストの道具を lint と型検査に入れる、S8 の対象を広げる、資料を P5 に合わせる。
- **P5b 見た目の保留の解除（済み、#55）**: [deferred](./deferred.md) の冒頭の 7 件。入れ方と値は [p5](./p5.md)「P5b」、再現度テストの扱いは [vrt](./vrt.md)「塗る矩形（cover）」。
- **P5c α版の準備（済み）**: 公開の条件 1〜5 の記録（実機は未確認）、Cloudflare Pages の設定・配信の CI・置き方（[deploy](./deploy.md)）、実施テストの手順書（[alpha-test](./alpha-test.md)）。Pages で 2 回目から開けなくなる Service Worker の問題を直した（[p5](./p5.md)「P5c」）。

### 4.6 そのほかの確認待ち

- P1 の本人の確認は必須にしない（利用者の決定 2026-12-09）。客観的な確認（ゲート・CI・対応表）は開発側に任せる（[development-flow](./development-flow.md)「人間確認と公開の条件」）。実機の Safari は「未確認」のまま残す。
- 保存の問題（容量不足・この版で読めない区画）は、解消されるまで帯と下部バーの印で表示する（利用者の決定 2026-12-09、[review-2026-12-08](./review-2026-12-08.md)）。
- 各 PR の「要判断」は PR の説明と [deferred.md](./deferred.md) の日付つきの節にある。2026-11-30 までの分は決定済み。

## 5. ゲートと環境の注意

```bash
npm run check                 # rules → lint → typecheck → 単体 → 契約
npm run build
npm run build-storybook
npm run vrt                   # 再現度。4174 番を使う
```

```bash
sed 's/4173/4398/g' playwright.config.ts > pw-tmp.config.ts
```

```bash
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium npx playwright test -c pw-tmp.config.ts --trace off --project=desktop-chromium --project=mobile-chromium
```

- 作業ツリーを複数使うときは**ポートがぶつかる**。e2e は上のように別の番号の設定を作って回し、終わったら消す。再現度テストは `npx vite --host 127.0.0.1 --port 4399 --strictPort` を別に起こして `npm run vrt -- --url http://127.0.0.1:4399/`。
- この環境の Chromium は `/opt/pw-browsers/chromium`。Playwright を入れ直さない。
- 再現度テストは時刻を 2026-11-19 10:24:36（JST）に固定している。値の決め方は [vrt.md](./vrt.md)。
- 再現度テストは**基準画像と同じ Chromium**（`chromium_headless_shell` 1243、157.0.8103.78）で撮る。e2e のために新しい Chromium（1254）を入れると、再現度テストもそちらで撮ってしまい、合格の境目にある画面（`p2e-settings-ai` の mobile）が落ちる（2026-12-09）。そのときは `VRT_CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell` を付けて回す（[vrt-results](./vrt-results.md) の help mobile の切り分けと同じ原因）。
- `@playwright/test` 1.65.2（2026-12-10 の依存の更新）で、Playwright が入れる Chromium は 1255（159.0.8154.6）になった。CI の e2e は `npx playwright install` でこれを入れて回る。再現度テストは CI で回していないので、手元で回すときは上の `VRT_CHROMIUM_EXECUTABLE_PATH` で基準の版（157、1243）を必ず指定する（指定しないと、入っている別の版で撮ることがある）。

## 6. 決まりごと（コミット・PR・資料）

- コミットの末尾は、作業するセッションが指定する2行（`Co-Authored-By:` と `Claude-Session:`）で終える。値はセッションの指示に従い、ここには書かない（モデルの識別子を資料に残さないため）。
- PR は draft で作る。本文の最後は「🤖 Generated with [Claude Code](https://claude.com/claude-code)」とセッションのリンク。GitHub のコメントの最後は「Generated by Claude Code」の脚注。
- モデルの識別子・個人のメールアドレスをファイル・コミット・PR に書かない（S8 が落とす）。
- 資料は日本語。表の列の数を揃える（S6）、リンクを切らさない（S7）。
- 依存は Dependabot が週に1回（月曜の朝）PR を出す（`.github/dependabot.yml`、2026-12-11 の利用者の決定）。パッチ・マイナーはまとめて1本、メジャーは1つずつ（Storybook は一緒）、`@playwright/test` は別の1本（パッチでも e2e の Chromium の版が変わるため）。来た PR もほかと同じく、CI・CodeQL・レビューを確かめてからマージする。メジャーと `@playwright/test` の PR は、e2e と再現度テスト（基準の Chromium を指定）も手元で回す。見送り中の版（`typescript` 6.1 以降・`@types/node` のメジャー）は `ignore` に入れてあり（セキュリティの更新も来ないことがあるので、Security タブのアラートを見る）、上げる条件は [deferred](./deferred.md)「依存の更新で、最新にしなかったもの」。

## 7. 決めたことの記録（どこを見ればよいか）

| いつ | 何を | どこに |
| --- | --- | --- |
| 2026-11-23〜24 | 見た目を変えない、PR の分け方、v0 からの移行はしない | [development-flow](./development-flow.md) 1・2章 |
| 2026-11-24〜26 | レビュー #1〜#9 の方針 | [review-flow](./review-flow.md) |
| 2026-11-27 | 配置・表示・実行を分ける、共通の通知、人前では隠すでも通知（伏せた文）、打刻はセッション | [p2a-followup](./p2a-followup.md) |
| 2026-11-29 | アラームのスイッチ＝通知、カウントダウン・予定の通知、週間の点、スケッチの保存 | [deferred](./deferred.md)「PR #25」 |
| 2026-11-30 | 予定の通知の既定は1時間前、カウントダウンは当日1回、割り勘の例文、受け渡しは空から、未読バッジとタブ、AI の状態は2つの軸（実行部分・モデル）、生成の上限は名前つきの既定値、スクリプト・受け渡しの「準備中」はそのまま | [deferred](./deferred.md) 各節 |
| 2026-12-01 | 何も起きなければ何もしない（設計思想） | 課題 #30 |
| 2026-12-04 | P3 を6段階に分ける（タブ→戻る操作→PWA→大きな記録→複数置く→style）。他のタブの変更を受けたら元に戻すの履歴はやり直す | [p3](./p3.md) |
| 2026-12-04 | レビューを受けて P3d を P3b より前に出す。他のタブの変更は履歴の上に置き直す（やり直さない）。全体の区画は書く前に取り込む。前面に来たタブが担当を引き取る | [p3](./p3.md)、[review](./review-2026-12-04.md) |
| 2026-12-05 | U8 画面は50枚（追加・複製・読み込みで共通の `DATA_LIMITS`、超えた分は消さない）。U9 実行中は表示できる幅に収まらないときだけ一覧へまとめる（PC・スマホ共通）。U10 人前では隠すは表示だけを伏せ、出ている知らせもすぐ伏せる。知らせた記録は発火ごと。寸法を確かめられない画像は処理しない。生成したパスワードの指紋はタブ間で共有しない | [review](./review-2026-12-05.md) |
| 2026-12-06 | 前面で新しく開いたタブも担当を引き取る。待っていた発火は知らせる直前に今の設定で確かめる | [review](./review-2026-12-06.md)、[p3](./p3.md) |
| 2026-12-08 | 画面の高さは画面ぶんだけ（横向きでもバーが画面の中）。待っていた知らせは知らせるときの設定で文面を作り、知らせたことの保存は実際に知らせたとき | [review](./review-2026-12-08.md) |
| 2026-12-10 | 待っている間に取り消されたカウントダウンは、同じ日にオンへ戻す・日付を戻すと、もう一度判定して1回知らせる | [review](./review-2026-12-10.md) |
| 2026-12-13 | P3e: 共有は必要最低限（区画の記録の4種: メモ・カウンター・ハビット・クイックリンク。表・スクリプトはしない）。置いたあと設定の「記録」で選ぶ。名前は自動の番号＋変えられる。メモに送る・開く先はメモが2つ以上のときだけ選ぶ。読み込んだファイルに無い配置の区画と記録は残す | [p3](./p3.md)「P3e 複数置く」 |
| 2026-12-14 | 見た目は直書きしない（利用者の指摘）。直書きの style をすべてクラスとトークンに置き換え、S10 で落とす。P3f は直書きの整理（P3f-1）と popover（P3f-2）の 2 つの PR に分ける | [p3](./p3.md)「P3f-1」、[development-flow](./development-flow.md)「見た目の正本としての CSS」 |
| 2026-12-14 | popover と anchor positioning は Baseline の Widely available より新しいので、使えるブラウザでだけ使う（実装ガイド「新しい機能は無くても使える飾りにだけ使う」）。重なりの層はトークンで書く（S11） | [p3](./p3.md)「P3f-2」 |
| 2026-12-15 | P4 は依存の少ない順の 7 段階（P4a〜P4g）。中継はこのリポジトリに同梱（Cloudflare Workers）、天気は Open-Meteo、GitHub のトークンは端末に保存して書き出さない | [p4](./p4.md) |
| 2026-12-16 | 天気・傘は設定「データ」で Open-Meteo を選んだらつなぐ（既定は見本で、外へ何も送らない）。取得した最後の予報は端末に残す（書き出さない） | [p4](./p4.md)「P4b 天気・傘」 |
| 2026-12-16 | GitHub PR は1つのリポジトリ（設定の owner/repo）の PR を出す。公開のリポジトリはトークン無しで取れる。トークンは端末だけ | [p4](./p4.md)「P4c GitHub PR」 |
| 2026-12-17 | RSS は設定「データ」で中継を選んだらつなぐ。フィードは設定で1行に1つ（行を足せる、仮に10まで）。中継の URL は RSS の設定ごと（読み込まない）。記事の行は押すと新しいタブで開く。中継は許すオリジン＋制限（公開のホストだけ・1MB・8秒・フィードだけ） | [p4](./p4.md)「P4d RSS」 |
| 2026-12-21 | スクリプトの実行環境は sandbox の iframe＋Worker（QuickJS は入れない）。スクリプトからの通信は止める。ほかから来たコードは、確かめる画面で「実行する」を押すまで確かめていない（この端末で書き換えても） | [p4](./p4.md)「P4e スクリプトの実行環境」 |
| 2026-12-21 | ローカルAIは GPU が WebLLM、CPU が wllama。モデルは Qwen3（0.6B・1.7B・4B）。Hugging Face から直接（押すまで送らない）。COOP・COEP のヘッダーは付けない | [p4](./p4.md)「P4f ローカルAI」 |
| 2026-12-22 | 受け渡しは直接（WebRTC）＋だめなら同梱の中継（相手が閉じていれば24時間預かる）。ペアリングは確認の絵文字を足す。鍵は組ごと（解除はその組だけ）。範囲は自分の端末＋共有の受け口（近くの端末・LocalSend はあと） | [p4](./p4.md)「P4g 受け渡し」 |
| 2026-12-23 | P5 は整理とデザインの保留の解除をして α版の実施テストができる状態にする。α版は Cloudflare Pages。バッジは赤系、スマホの受け取りの帯は下部バーの上、主役と脇役の差は B 少し沈める（画像で比べて選んだ） | [p5](./p5.md) |
| 2026-12-10 | 読み込む前の写しは、記録を全部書き戻せるまで残す。「会話を保存」をオフにしたら写しの会話も消す。一部しか読めなかった書き出しは `partial` と書き、読み込んでもファイルに無い記録を消さない。読み込んだあとに大きな記録を変えたら「元に戻す」の前に確かめる | [review](./review-2026-12-10.md)、[p3](./p3.md) |
| 2026-12-03 | #30: 描き直しは表示が実際に変わる単位（秒・分・時・日）で、表示中だけ。見回りをやめて変わったときだけ見る。1秒の時刻の interval は残す（費用が小さい） | [idle](./idle.md) |
| 2026-12-03 | データ表示の入れ方は P4（部品として使う見込み）。メーターは端末の状態を読み、見せ方と取り先（フィード）を分ける | [data-feeds](./data-feeds.md)、[deferred](./deferred.md)「P2f」 |
