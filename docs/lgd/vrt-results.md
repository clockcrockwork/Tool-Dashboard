# 再現度テストの結果

合格ライン: 1画面ごとに SSIM ≥ 0.95 かつ 差分画素率 ≤ 5%（[開発フロー](./development-flow.md) 5章）。比較対象はプロトタイプ現行版から作った基準画像（`vrt/baselines/`）。本実装は `npm run build` の成果物を `vite preview` で配信して撮影（dev サーバーの HMR によるぶれを避けるため）。

## 2026-11-23 P0＋P1（土台・シート・重なる層・最初の7個）

結果: **48 / 48 合格**（12シナリオ × desktop・mobile × light・dark）。

| シナリオ | SSIM の最小 | 差分率の最大 | 判定 | メモ |
| --- | --- | --- | --- | --- |
| home-tour | 0.9999 | 0.00% | 合格 | |
| home | 0.9999 | 0.01% | 合格 | 開いた直後の検索欄のフォーカス枠を含む |
| menu | 0.9999 | 0.01% | 合格 | |
| settings | 0.9984 | 0.02% | 合格 | |
| index | 1.0000 | 0.00% | 合格 | |
| add | 0.9999 | 0.00% | 合格 | |
| edit | 0.9999 | 0.01% | 合格 | |
| widget-settings | 0.9999 | 0.01% | 合格 | |
| help | 0.9998 | 0.03% | 合格 | |
| dialog | 0.9785 | 0.81% | 合格 | 暗幕の下のペアリングコードと QR は乱数で作るため、プロトタイプと値が違う（仕組みは同じ） |
| toast | 0.9999 | 0.01% | 合格 | |
| fullscreen-clock | 0.9999 | 0.00% | 合格 | |

参考（合否に使わない）: `design/claude-design/gallery/` の古い版の12枚とプロトタイプ現行版の差は `vrt/baselines/gallery-reference.json`（SSIM 0.78〜0.99）。

## 2026-11-24 レビュー対応後（`64cf35e`）

結果: **48 / 48 合格**。最小は dialog desktop light（SSIM 0.9770・差分率 0.84%。乱数のペアリングコードと QR）。メモの初期本文を「# メモ」に変えたため（`deferred.md`）、メモが写る desktop の画面（home・home-tour・menu・settings・index・add・edit・widget-settings・help・toast）に SSIM 0.996〜0.998・差分率 0.05〜0.07% の差が出た。差はメモの1行目と提案の帯だけ（差分画像で確認）。mobile は 0.9998 以上。

## 2026-11-24 P2a 時間（ブランチ `feat/lgd-p2a-time`）

結果: **64 / 64 合格**（既存 48 ＋ P2a 16）。P2a の5シナリオ（`p2a-board`・`p2a-board-2`・`p2a-board-3`・`p2a-pomo-settings`・`p2a-punch-in`）はすべて SSIM 0.9999 以上・差分率 0.01% 以下。`p2a-punch-in` は本実装の打刻のトーストが「元に戻す」付き（10 秒）なので、待ちの上限を 15 秒にした（`vrt/scenarios.ts`）。

## 2026-11-27 P2a 継続（実行の寿命・共通の通知・打刻の作り直し。ブランチ `feat/lgd-p2a-time`）

本実装はコード `70c198e`（`61042e7` まで `src/` は README だけの変更）を `npm run build` → `vite preview`（127.0.0.1:4198）で撮影。Chromium は `chromium_headless_shell` 157.0.8103.78（基準画像と同じ）。

結果: **64 / 64 合格**（17 シナリオ）。

**打刻を覆い隠して比べる**: 打刻は利用者の決定で作り直し（`p2a-followup.md` 4章）、プロトタイプと比べられないので、`p2a-board`・`p2a-board-2`・`p2a-punch-in` で打刻（`.w[data-w="punch"]`）を両対象とも覆った（`vrt/scenarios.ts` の `mask`、仕組みは `vrt.md`「覆い隠す範囲」）。基準画像はプロトタイプから覆って撮り直した（p2a-board desktop ×2、p2a-board-2 mobile ×2、p2a-punch-in ×4 の8枚。p2a-board mobile は打刻が画面の外なのでバイト単位で同じ）。撮り直した8枚は、前の基準画像と比べて変わった画素がすべて覆った範囲の中（範囲の外は0画素）。打刻の新しい見た目は Storybook の `PunchWidget` と e2e `e2e/punch.spec.ts` で確かめる（再現度の合否には入らない）。

| シナリオ | SSIM の最小 | 差分率の最大 | 判定 | メモ |
| --- | --- | --- | --- | --- |
| 共通 12 シナリオ（48 枚） | 0.9770（dialog desktop light） | 0.84%（同） | 合格 | 前回（11-24）と同じ値。help mobile は 0.9998・0.03% |
| p2a-board | 1.0000 | 0.00% | 合格 | 打刻を覆う |
| p2a-board-2 | 1.0000 | 0.00% | 合格 | 打刻を覆う（覆う前の同日の実行では SSIM 0.858 で不合格。p2a-punch-in mobile も 0.858） |
| p2a-board-3 | 1.0000 | 0.00% | 合格 | |
| p2a-pomo-settings | 0.9826（desktop light） | 0.36%（同） | 合格 | 差はシートの末尾に増えた共通の通知の一文「ダッシュボードを開いている間だけ知らせます」（`p2a-followup.md` 3章、実装ガイド 7.2）。mobile は 0.9999 |
| p2a-punch-in | 0.9979（desktop dark） | 0.01% | 合格 | 打刻を覆う。desktop に残る差はタイムログの末尾の行の「（本業）」だけ（下） |

- **p2a-punch-in desktop のタイムログの行**: 本実装は「10:24 出勤（本業）」（行の文に業務の種類を入れる決定、4章の4）、プロトタイプは「10:24 出勤」。差分画像の赤い画素 light 151・dark 165 のうち 133・143 がこの行の「（本業）」にあり、残り 18・22 はガラスのぼかしの丸めの散らばった1〜2画素の点（ほかの画面と同じぶれ）。合格ライン内なので覆わずに比べ、利用者の決定による既知の差として扱う。
- **help mobile の不合格（SSIM 0.93）の切り分け — 結論: 環境（撮影に使った Chromium の版）。コードの変更ではない。基準画像は撮り直さない。**
  - PR #22（`.worktrees/lgd` の `c59b9ba`）と p2a（`70c198e`）をそれぞれ `vite build` して別々に `vite preview` し、同じハーネス・同じ Chromium で `help` を撮った。

    | 撮った Chromium | c59b9ba | 70c198e | c59b9ba と 70c198e の画像どうし |
    | --- | --- | --- | --- |
    | `chromium_headless_shell` 157.0.8103.78（基準と同じ） | mobile 0.9998・0.02〜0.03%、合格 | 同じ値、合格 | SSIM 1.0000・0.00%（4枚とも） |
    | Chrome for Testing 153.0.8010.12（`/opt/pw-browsers/chromium-1243/chrome-linux64/chrome`） | mobile 0.9295 / 0.9299、**不合格** | 同じ値、**不合格** | SSIM 1.0000・0.00%（3枚はバイト単位で同じ） |

  - 同じコードを 157 と 153 で撮った画像どうしは mobile SSIM 0.930・差分率 2.3〜2.4%（desktop 0.985・1.1%）。差分画像では差が `kbd`（`ui-monospace, SFMono-Regular, Menlo, monospace`）の `Esc`・`Ctrl`・`⌘`・`/`・`E` のキーの枠と、`⌘` の枠の幅で折り返しがずれた2つ目のヒントより下の行に集まり、元の不合格の差分画像と同じ形。
  - 再現の条件: e2e 用の `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome` を付けたまま `npm run vrt` を回すと、ハーネスがその Chromium（153）で撮っていた。p2a の前回の記録（11-24、64/64 合格）は 157 で撮った。
  - 対処（テスト実施層、`vrt/**`）: 再現度テストは `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` を読まない（使うときは `VRT_CHROMIUM_EXECUTABLE_PATH`）。基準画像と違う版で撮ると警告し、`summary.json` の `environment.browser` とレポートに版を記録する。今回の 64 枚は `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` を付けたシェルで回し、157 で撮られたことを確かめた。UI/UX 層の修正は不要。

**機能・データのゲート**（再現度とは別）: `npm run check` 通過（lint・型・単体 37 ファイル 368 件・契約 4 ファイル 29 件）。`npm run build` 通過。e2e（Chromium 153、desktop-chromium・mobile-chromium）61 件合格・5 件は既存の条件付きスキップ・失敗 0。うち打刻の e2e `e2e/punch.spec.ts` 6 件 × 2 = 12 件（(a) 種類の選択が再読み込みで残る、(b) 種類の追加・名前・削除と元に戻すで元の位置、(c) v1 の移行で dv:2 に／組にできない v1 はロックして保存 bytes を変えない、(d) 夜勤は出勤した日・月に入る、月末の夜勤は翌月に入らない）。WebKit（Playwright）・実機 Safari は未確認。

## 2026-11-27 P2b 予定と記録（ブランチ `feat/lgd-p2b-records`）

結果: **84 / 84 合格**（既存 64 ＋ P2b 20）。P2b の6シナリオ（`p2b-board`・`p2b-board-2`・`p2b-board-3`・`p2b-counter-delete`・`p2b-habit-settings`・`p2b-sketch-full`）はすべて SSIM 1.0000・差分率 0.00%。全体の最小は従来どおり dialog（乱数の QR）と、メモの初期本文の変更による desktop の差（`deferred.md`）。撮影の Chromium は 157（基準と同じ）。

## 2026-11-27 P2c 情報（ブランチ `feat/lgd-p2c-info`）

結果: **106 / 106 合格**（既存 84 ＋ P2c 22）。P2c の最小は `p2c-sun-place` mobile（SSIM 0.973・差分率 0.79%。選択メニューを開いた状態での許可のカードの文字の濃さ）。日の出・日の入りの段階表示は 0.993〜0.997。

## 2026-11-29 P2d-1 道具・前半（ブランチ `feat/lgd-p2d1-tools`）

結果: **134 / 134 合格**（既存 106 ＋ P2d-1 28）。P2d-1 の9シナリオはほぼ SSIM 1.0000・差分率 0.00%（パスワードの文字列 `<output>` は乱数のため両方で覆う）。

## 2026-11-29 P2d-2 道具・後半（ブランチ `feat/lgd-p2d2-tools`）

結果: **172 / 172 合格**（既存 134 ＋ P2d-2 38）。P2d-2 の12シナリオ（`p2d2-board`・`p2d2-board-2`・`p2d2-board-3`・`p2d2-table-edit`・`p2d2-table-more`・`p2d2-script-noin`・`p2d2-script-edit`・`p2d2-imgconv-sample`・`p2d2-imgconv-side`・`p2d2-share-request`・`p2d2-share-notice`・`p2d2-share-devices`）は、`p2d2-share-notice` mobile（SSIM 0.9964 / 0.9970・差分率 0.09% / 0.12%。上部の帯の文字の描画）を除いてすべて SSIM 1.0000・差分率 0.01% 以下。全体の最小は従来どおり `p2c-sun-place` mobile dark（0.9727）と dialog desktop light（0.9770）。撮影の Chromium は 157.0.8103.78（基準と同じ）。

- 覆いは `p2d2-share-devices` の見本の QR とコードだけ（乱数。[vrt.md](./vrt.md)「P2d-2 のシナリオ」）。スクリプトの実行の結果・エラーの画面は撮らない（本実装はコードを実行しない。`deferred.md`「P2d-2」）。
- 受け渡しの行と画像変換のファイル行の見出しは、プロトタイプの差し込みの span に `.cn span` が効いた見た目にそろえた（`deferred.md`「プロトタイプの差し込みの span」）。そろえる前は受け渡しが写る mobile の画面が SSIM 0.950〜0.959 まで下がっていた。
- **環境の注意（このワークツリーだけ）**: `node_modules` が別のワークツリー（`.worktrees/p2d1`）へのシンボリックリンクなので、`npm run vrt` が起動する dev サーバーはバンドルしたフォント（`@fontsource`）を「Vite serving allow list の外」として 403 で返し、本実装が代わりのフォントで描かれて文字の多い画面の数値が下がる（同じ日の実行で P2d-2 は SSIM 0.95〜0.99）。今回の数値は、`server.fs.allow` にそのパスを足した一時的な設定（コミットしない）で dev サーバーを 127.0.0.1:4174 に起動し、`npm run vrt -- --url http://127.0.0.1:4174/` で撮ったもの。コードと基準画像の差ではない。

**機能・データのゲート**（再現度とは別）: `npm run check` 通過（lint・型・単体 72 ファイル 715 件・契約 4 ファイル 29 件）。`npm run build` 通過（「見本で試す」と受信の見本の文言は本番のビルドに入らないことを `dist/assets` で確認）。`npm run build-storybook` 通過（311 ストーリー）。e2e（Chromium、desktop-chromium・mobile-chromium、別ポート 4392）147 件合格・5 件は既存の条件付きスキップ・失敗 0。うち `e2e/tools2.spec.ts` 10 件 × 2 = 20 件（表の保存と再読み込み・行の削除の元に戻す・CSV／Markdown のコピー、スクリプトの明示の Run とコードを実行しないこと・結果を保存しないこと・入力を取得できない・クリップボードの許可のお願い・Alt+1、画像変換の WebP 変換・AVIF の失敗と「JPEGでもう一度」・一覧を保存しない、受け渡しの「未送信」・保存と再読み込み・消すの元に戻す・クリップボード履歴からの送信・受信の帯と確認のカード、人前では隠すの既定）。強制停止・古い結果を捨てる・上限は単体テスト（`src/widgets/script/script.test.ts`、手で動かすエンジンと fake timers）。WebKit（Playwright）・実機 Safari は未確認。

## 2026-11-30 P2d-2 の利用者の決定の反映（受け渡しの最初の一覧は空・未読のバッジとタブ名・再読み込みの確認）

結果: **172 / 172 合格**（`npm run vrt`、dev サーバーを自動起動。`node_modules` が実体になったので一時的な設定は不要）。撮影の Chromium は 157.0.8103.78（基準と同じ）。

- 受け渡しの最初の一覧が空になった（利用者の決定 2）。**基準画像はプロトタイプのまま**（見本の2行が写る）。
  - desktop のボードが写る `p2d2-board`・`p2d2-table-edit`・`p2d2-table-more`・`p2d2-script-noin`・`p2d2-script-edit`・`p2d2-imgconv-sample` は SSIM 0.9673〜0.9675・差分率 0.16〜0.17%、`p2d2-imgconv-side` は 0.9691 / 0.9726、`p2d2-share-request` desktop は 0.9759 / 0.9757・0.12%。覆わずに合格（差は受け渡しの一覧の見本の2行と空の表示だけ）。これが全体の最小。
  - 覆う前に割った画面: `p2d2-board-3` mobile（目印の行が無く撮影失敗）、`p2d2-share-devices` mobile（SSIM 0.9185 / 0.9254・差分率 0.74% / 0.78%）。この2つは受け渡しの一覧の範囲（`.w[data-w="share"] .scr`）を両対象とも覆い、基準画像をプロトタイプから撮り直した（6枚）。覆ったあとは SSIM 1.0000・差分率 0.00%。
  - mobile の `p2d2-board`・`p2d2-table-edit`・`p2d2-script-*`・`p2d2-imgconv-sample`・`p2d2-share-request`・`p2d2-share-notice` は受け渡しが写らないので SSIM 1.0000。
- 未読のバッジ・タブ名・再読み込みの確認は、既存のシナリオには写らない（未読のある画面・再読み込みの確認を撮っていない）。e2e と単体テストで確かめる。

**機能・データのゲート**: `npm run check` 通過（単体 72 ファイル 720 件・契約 4 ファイル 29 件）。`npm run build` 通過（「見本で試す」と受信の見本の文言は本番のビルドに入らない）。`npm run build-storybook` 通過（311 ストーリー）。e2e（Chromium、desktop-chromium・mobile-chromium、別ポート 4392）149 件合格・5 件は既存の条件付きスキップ・失敗 0（`e2e/tools2.spec.ts` は 11 件 × 2。未読のバッジとタブ名が、受け渡しを置いていなくても・再読み込みのあとも出る、を足した）。WebKit（Playwright）・実機 Safari は未確認。


## 2026-11-30 P2e ローカルAI（ブランチ `feat/lgd-p2e-ai`）

結果: **210 / 210 合格**（既存 172 ＋ P2e 38）。本実装は開発用のサーバー（`npx vite --host 127.0.0.1 --port 4399 --strictPort`）を `npm run vrt -- --url http://127.0.0.1:4399/` で撮影。撮影の Chromium は `chromium_headless_shell` 157.0.8103.78（基準と同じ）。P2e の基準画像はプロトタイプ現行版から作った（`npm run vrt:baseline -- -s p2e-…`）。

| シナリオ | SSIM の最小 | 差分率の最大 | 判定 | メモ |
| --- | --- | --- | --- | --- |
| p2e-board | 0.9999 | 0.01% | 合格 | AIの帯（未準備）・言語の組・入力と訳文・例の依頼・定型ボタン |
| p2e-translate-swap | 0.9999 | 0.01% | 合格 | |
| p2e-chat-tool | 0.9999 | 0.01% | 合格 | 入力欄が 64px に伸びる |
| p2e-translate-big | 0.9999 | 0.01% | 合格 | 前面表示（desktop は入力と訳文が左右） |
| p2e-chat-front | 0.9999 | 0.00% | 合格 | mobile だけ |
| p2e-translate-settings | 0.9999 | 0.02% | 合格 | |
| p2e-chat-settings | 0.9999 | 0.02% | 合格 | |
| p2e-settings-ai | 0.9999 | 0.02% | 合格 | 全体の設定の「ローカルAI」（状態・区分・動かし方・ボタン） |
| p2e-nogpu | 0.9999 | 0.01% | 合格 | 表示テスト「AI: GPUなし」＋動かし方「GPU」 |
| p2e-ai-err | 0.9999 | 0.02% | 合格 | 表示テスト「AI: 失敗」。プロトタイプは模擬のダウンロードと読み込みを経て、本実装はすぐ失敗の帯（終わりの画面を比べる） |

- 覆いは無い。ダウンロード中・読み込み中・生成中・訳文・応答の画面は撮らない（本実装はダウンロード・生成をしない。`deferred.md`「P2e」、[vrt.md](./vrt.md)「P2e のシナリオ」）。見た目は Storybook（`TranslateWidget`・`ChatWidget` の見本の状態）とギャラリーの12章で確かめる。
- 既存の 172 枚は前回と同じ（全体の設定の「ローカルAI」の節をつないだが、`settings` は節が閉じているので変わらない: desktop SSIM 0.9976〜0.9978、mobile 0.9999〜1.0000）。全体の最小は `dialog` desktop light（0.9770・0.84%。乱数の QR とコード）。

**機能・データのゲート**（再現度とは別）: `npm run check` 通過（lint・型・単体 75 ファイル 770 件・契約 4 ファイル 29 件）。`npm run build` 通過（見本の訳文・応答、テスト用のエンジンは本番のビルドに入らない。表示テストの節は開発用のビルドだけで描かれ、`e2e/production.spec.ts` を `vite preview` に対して回して通過。「AI: GPUなし」「AI: 失敗」の文言は前の版から本番のバンドルに文字として残っている（描かれない）。表示テストの「AI: 失敗」の処理は `import.meta.env.DEV` で本番から消える）。`npm run build-storybook` 通過（334 ストーリー）。e2e（Chromium、desktop と mobile。別のポート 4398 の dev サーバー）164 件通過・6 件スキップ（`e2e/ai.spec.ts` 15 件＋mobile だけの1件が desktop でスキップ）。WebKit（Playwright）と実機 Safari は**未確認**。

## 2026-11-30 P2e 利用者の指摘の反映（ローカルAIの状態を実行部分とモデルの2つの軸に。ブランチ `feat/lgd-p2e-ai`）

結果: **202 / 202 合格**（既存 172 ＋ P2e 30）。本実装は開発用のサーバー（`npx vite --host 127.0.0.1 --port 4399 --strictPort`）を `npm run vrt -- --url http://127.0.0.1:4399/` で撮影（撮影後に止めた）。Chromium は 157.0.8103.78（基準と同じ）。

- この版には実行部分が無いので、AIの帯は最初から「この版ではローカルAIを使えません」（ボタンなし）。プロトタイプの「端末内で動くAIです。初回のみ約1.0GB」［準備する］と違う（`deferred.md`「利用者の指摘・決定で、P2e を変えたもの」1）。
- 覆う前: mobile の `p2e-board`・`p2e-translate-swap`・`p2e-chat-tool` が SSIM 0.9456〜0.9459・差分率 1.85〜1.87% で**不合格**。この3シナリオの mobile だけ AIの帯（`.w[data-w="translate"] .ais`・`.w[data-w="chat"] .ais`）を両対象とも覆い、基準画像を（その mobile の6枚だけ）プロトタイプから覆って撮り直した → SSIM 0.9999〜1.0000・差分率 0.00〜0.01%。
- 覆わずに合格した画面（帯の差が残る）: desktop の `p2e-board`・`p2e-translate-swap`・`p2e-chat-tool` 0.9864〜0.9871・0.47〜0.48%、`p2e-translate-big` desktop 0.9865〜0.9894・0.40〜0.41%、mobile 0.9721〜0.9725・0.92〜0.93%、`p2e-chat-front` 0.9723〜0.9728・0.92〜0.95%、`p2e-translate-settings` desktop 0.9874〜0.9877、mobile 0.9739〜0.9744・0.91〜0.93%、`p2e-chat-settings` desktop 0.9876〜0.9879、mobile 0.9991、`p2e-settings-ai`（状態の行「この版では使えません・標準・…」と押せない「準備する」）desktop 0.9730〜0.9733・0.61%、mobile 0.9638・1.00〜1.03%。
- `p2e-nogpu`・`p2e-ai-err` は外した（モデルの軸・GPU の帯は実行部分が無いと出ない）。基準画像8枚も消した。
- 既存の 172 枚は前回と同じ（`settings` desktop 0.9976〜0.9978、全体の最小は `dialog` desktop light 0.9770・0.84%）。

**機能・データのゲート**: `npm run check` 通過（単体 75 ファイル 773 件・契約 4 ファイル 29 件）。`npm run build` 通過（帯とトーストの新しい文言は本番に入る。見本の訳文・応答・テスト用のエンジン・「ローカルAIは準備中」は入らない）。`npm run build-storybook` 通過（335 ストーリー）。e2e（Chromium、desktop と mobile、ポート 4398）164 件通過・6 件スキップ（`e2e/ai.spec.ts` 15 件＋mobile だけの1件が desktop でスキップ）。WebKit と実機 Safari は未確認。

## 2026-12-02 P2f データ表示（ブランチ `feat/lgd-p2f-data`）

- 新しいシナリオ: `p2f-board`（desktop・mobile）・`p2f-board-2`（mobile）の6枚。プロトタイプから基準画像を作り、**6枚とも SSIM 1.0000・差分率 0.00%**。覆い隠しなし。
- 全体: **208 / 208 合格**（P2e の 202 ＋ 6）。
- 同じとき: 単体 777・契約 29、e2e 164 合格（Chromium のデスクトップとスマホ）。WebKit と実機の Safari は未確認。

## 2026-12-03 メーターを端末の状態に（ブランチ `feat/lgd-p2f-data`）

- メーターが端末の値を読むようになった。再現度テストは電池・保存領域・メモリの API を見本と同じ値（82・61・47）に固定し、本物と同じ経路で読む（[data-feeds](./data-feeds.md) 4章）。
- 全体: **208 / 208 合格**。P2f の6枚は SSIM 1.0000・差分率 0.00% のまま。
- 同じとき: 単体 785・契約 29、e2e 168 合格（Chromium のデスクトップとスマホ）。WebKit と実機の Safari は未確認。

## 2026-12-04 メーターの行を覆う（ブランチ `feat/lgd-p2f-data`、レビュー対応 U7）

- 利用者の決定 U7 でメーターに「設定の保存先」の行を足して4行にした（ストレージの行は「大きな記録」）。プロトタイプは3行なので、覆う前は mobile の `p2f-board-2` が SSIM 0.847・差分率 4.4% で不合格、desktop の `p2f-board` も 0.962 に下がった。
- `p2f-board`・`p2f-board-2` でメーターの行の範囲 `.w[data-w="meter"] .in` を両対象とも覆い、基準画像をプロトタイプから撮り直した。前の基準画像と比べて、変わった画素はすべて覆った範囲の中（desktop 52,938・mobile 55,100 画素、範囲の外は 0）。mobile の `p2f-board` はメーターが2ページ目なので塗られず、変化なし。
- P2f の6枚は覆ったあと SSIM 1.0000・差分率 0.00%。メーターの4行の見た目は e2e（`meter.spec`、4行がウィジェットに収まる）で確かめる。

