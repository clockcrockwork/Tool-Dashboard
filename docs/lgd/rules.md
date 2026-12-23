# 自動で判定する決まり（lint・構造チェック）

決まりは**人が読んで守る**のではなく、**道具が落とす**ようにする。ここに書いた決まりは `npm run check`（CI の `Check.yml` も同じ）で自動に判定され、破ると止まる。エラーの文に「どこを使えばよいか」が出る。

```bash
npm run rules    # 構造チェック（S1〜S11）。数秒
npm run lint     # ESLint（型つき）。下の G1〜G5 を含む。src・contracts・relay・e2e・vrt・.storybook・scripts/check-rules.mjs・設定ファイルを見る
npm run check    # rules → lint → typecheck → 単体 → 契約（全部）
```

`npm run typecheck` は アプリ・コア・Service Worker・中継・再現度テスト・e2e（`e2e/tsconfig.json`、`playwright.config.ts` を含む）の型を見る。e2e と再現度テストの道具は P5a（2026-12-23）から lint と型検査に入れた（それまでは Playwright が型を見ずに動かしていた）。

例外を足すときは、決まりを弱めずに**例外の一覧に理由つきで1行足す**（下の「例外の足し方」）。

## 1. ESLint のガードレール（`eslint.config.mjs`、G1〜G5）

| ID | 対象 | 禁止 | 代わりに使う（持ち主） |
| --- | --- | --- | --- |
| G1 | `src/**` すべて | `eval`、`new Function`、文字列の `setTimeout` など | 使わない。スクリプトの実行は境界 `src/widgets/script/engine.ts` の向こう（schema v0 R17、#16） |
| G1 | `src/**`（テストと `src/widgets/script/sandbox.ts` を除く） | `new Worker`・`new SharedWorker`、iframe の `srcdoc`・`sandbox`、`createElement('iframe')`、テンプレートの `<iframe>`（`npm run rules`） | コードを動かす場所を作るのは実エンジン `sandbox.ts` だけ（別の realm・通信を止める CSP を一か所で守る。P4e）。例外はローカルAIの推論の Worker だけで、作れるのは `src/widgets/localai/real/browser.ts`（中身は同梱の WebLLM だけ。利用者のコードは動かさない。そこでも iframe・srcdoc は作れない。P4f） |
| G2 | `src/widgets/**`、`src/app/shell/**`、`src/app/parts/**`（テストを除く） | `localStorage`・`sessionStorage`・`indexedDB` | 設定・記録は `useWidget(id)` の `cfg`/`data`（保存は `src/app/store/persist.ts`）。大きな記録は `src/widgets/shared/record.ts`（`asyncRecord`）→ `src/app/store/records.ts`。保存しない状態は `d.ui` か `runtimeOf(d)` |
| G2 | 同上 | `Notification` | `notify()`・`askPerm()`（`src/app/runtime/notify.ts`・`permission.ts`） |
| G2 | 同上 | `fetch`・`XMLHttpRequest`・`WebSocket`・`EventSource`・`navigator.sendBeacon`・`window.fetch` | 通信は `adapter.ts` の境界（P4）。見本のデータは `src/widgets/shared/source.ts` |
| G2 | 同上 | `RTCPeerConnection`・`BroadcastChannel`・`caches`（P4g） | 端末どうしの通信とタブ間の連絡は `adapter.ts` の境界（`src/widgets/share/net/adapter.ts`）か `src/app/store/records.ts`。Cache Storage は Service Worker（`src/sw/sw.ts`）のもので、ページは入口（`src/main.ts`）から渡された口で読む |
| G3 | 同上 | `navigator.clipboard` | 書き込みは `copyText()`（`src/app/store/copy.ts`。書けたときだけ成功と言う）。読み取りは `askPerm` ＋ 種類の `device.ts` |
| G3 | 同上 | `navigator.getBattery`・`navigator.storage`・`navigator.deviceMemory`・`performance.memory`（端末の値） | フィード（`src/widgets/shared/feed.ts`）を種類の `device.ts` に置く（[data-feeds](./data-feeds.md)）。表示部品は取り先を知らない |
| G3 | 同上 | `Math.random` | `crypto.getRandomValues`（開発フロー 4章「時刻・乱数」）。音・見た目のノイズは `device.ts` に置く |
| G5 | `src/widgets/**`（テスト・`shared/time.ts`・全画面の時計・スライドの進みを除く） | 毎秒の時刻 `d.ui.t` を直接読む（ほかの画面・未配置・裏のタブでも毎秒描き直される） | `useShownNow`、分・時・日でしか変わらない表示は `useShownBy(d, id, BY_MINUTE \| BY_HOUR \| BY_DAY)`（`src/widgets/shared/time.ts`、[idle](./idle.md)） |
| G4 | 同上 | `import 'dexie'`、`dashboard.css` の import | IndexedDB は `src/app/store/records.ts` だけ。`dashboard.css` はアプリの入口が1回だけ読む |

既存の決まり（前から）: `src/core/**`・`src/tools/**` はブラウザのグローバル・Vue・Node・動的 import を使わない（`contracts/boundaries.test.ts` が確かめる）。

**例外（ブラウザの API に直接触る唯一の場所）**: `src/widgets/clip/device.ts`（クリップボードを読む）、`src/widgets/mixer/device.ts`（ノイズの音）、`src/widgets/meter/device.ts`（電池・保存領域・メモリ）、`src/widgets/**/adapter.ts`（P4 の通信）。新しい例外は `eslint.config.mjs` の最後のブロックに足し、その種類の `device.ts`/`adapter.ts` に閉じ込める。

## 2. 構造チェック（`scripts/check-rules.mjs`、S1〜S11。S10 のコード側は eslint）

| ID | 決まり | 落ちたときにやること |
| --- | --- | --- |
| S1 | `src/app/styles/dashboard.css` はプロトタイプの CSS そのまま（sha256 を `scripts/rules/dashboard.css.sha256` に固定） | 見た目の調整は `src/app/styles/overrides.css` へ。プロトタイプを丸ごと取り込み直したときだけ、同じコミットでハッシュを更新し、コミットの文に書く |
| S2 | 実装した種類（`src/widgets/index.ts` の `WIDGETS`）は、登録（`registry.ts`）にあり、Storybook（`src/gallery/stories/<Kind>Widget.stories.ts`）と再現度テストのシナリオ（`vrt/scenarios.ts` に名前が出る）を持つ | ストーリーとシナリオ（基準画像はプロトタイプから）を足す（スキル `lgd-add-widget`・`lgd-vrt`）。ホーム画面に最初から置かれる P1 の5種は、ホームのシナリオで写るので例外 |
| S3 | `src/widgets/` のフォルダは登録の種類か、共有のフォルダ（`shared`・`localai`）だけ | 共有のコードは `src/widgets/shared/` へ |
| S4 | `<種類>/runner.ts` は `WIDGET_RUNNERS` に、`<種類>/data.ts` は `WIDGET_DATA` に登録されている | `src/widgets/index.ts` に足す。`data.ts` は `src/widgets/saved.test.ts` の `SHAPE` にも足す（保存しないものが入らないことの単体テスト） |
| S5 | `src` の `.vue` にグローバルな `<style>` を書かない（P3f で、ウィジェットだけからすべての部品に広げた） | `<style scoped>` か、共通の部品クラス `src/app/styles/parts.css` |
| S6 | Markdown の表は、どの行もヘッダーと同じ列の数 | 列を足す・`\|` をエスケープする（過去に R15a で崩れた） |
| S7 | Markdown の相対リンクの先が存在する | パスを直す |
| S8 | 追跡しているファイル（`.ts`・`.vue`・`.md`・`.mjs`・`.js`・`.json`・`.yml`・`.yaml`・`.toml`・`.webmanifest`・`.css`・`.html`。`design/` とロックファイルを除く）に個人のメールアドレスとモデルの識別子を書かない | 消す（コミットの文・PR の本文も同じ決まり） |
| S10 | 見た目を直書きしない（P3f）。テンプレートに静的な `style="…"`（`btn-style="…"` のような style の文字列の props も）を書かない。`:style`（`v-bind="{ style }"` も）には変わる値だけを渡し、宣言の文字列（`'a: b'`）や、性質に決まった値（`{ height: '28%' }`・`{ zIndex: 1 }`）、決まった値 2 つの切り替え（`{ c: on ? '1' : '0' }`、`:class` で切り替える）、それらを入れた script の `const` を書かない。テンプレートは Vue のパーサー（`vue/compiler-sfc`）で読むので、引用符やバッククォートの違いで通らない。コード（`.ts` と `.vue` の `<script>`）は eslint の `no-restricted-syntax`（`eslint.config.mjs` の `S10_SYNTAX`）が見る: `style` に文字列や決まった値のオブジェクトを渡す（`h()` も）、`el.style.x =`・`.cssText =`・`style.setProperty('color', …)`・`setAttribute('style', …)`・`Object.assign(el.style, …)`。CSS の変数（`style.setProperty('--tw', …)`）は変わる値の渡し方として許す。片方が値なし（`undefined`・`null`）の切り替え（`k ? '1px' : undefined`）も、決まった値の切り替えとして落とす。性質の値が script の最上位の `const` の名前、または代入し直さない `let`（script でもテンプレートの `@click="x = …"` でも）の名前なら、その中身までたどる。限界: 代表的な書き方を落とす。computed や関数の戻り値、`el.style` の別名を通したものはレビューで見る | 決まった見た目はクラスへ。どの部品でも同じ意味のもの（並べ方・間・文字の大きさのトークン・アイコンの大きさ）は `src/app/styles/parts.css` の `u-*`、その部品だけのものは `<style scoped>` に役割の名前（`sun-head` のように種類の略＋役割）で。変わる値（位置・幅・色の計算結果）は `:style` に残す。詳しくは [development-flow](./development-flow.md)「見た目の正本としての CSS」 |
| S11 | 重なりの順は層のトークンで書く（P3f-2、実装ガイド 3章「重なりの順」）。`dashboard.css` 以外の CSS と `.vue` の `<style>`（`src`・`.storybook`）の `z-index` は、`overrides.css` の `:root` にある層のトークン（`var(--z-sheet)` など）、`auto`、部品の中だけの重なりの小さな数（-1〜5、表の固定セルなど）のどれか。限界: `:style="{ zIndex: n }"` のような変わる値は S10 も通すので見ない（層を数字で置く抜け道になる。レビューで見る） | 新しい層は `overrides.css` の `:root` にトークンを足し、[development-flow](./development-flow.md)「重なりの順」の表にも書く |
| S9 | 部品が作る大きな記録のキー（`id + ':<末尾>'`）は、すべて `WIDGET_RECORDS`（`src/widgets/records.ts`）にその種類で載っている（載っていないと書き出し・読み込みから黙って漏れる。P3d、レビュー 2026-12-10 #36 のあと） | `WIDGET_RECORDS` に末尾・種類・`clean` を足す |

## 3. テストが守っている決まり（すでにあるもの）

| 決まり | テスト |
| --- | --- |
| 記録に保存しないもの（画面の一時状態・録音・画像・現在地・スクリプトの結果・生成途中の応答・鍵）が入らない | `src/widgets/saved.test.ts` |
| 登録の項目（`run`・`perm`・`states`・`refresh`・`keys`・`priv`）の整合。`run: watch/continuous` の種類と runner、通知を使う種類 | `src/app/registry/registry.test.ts` |
| 実行管理（未配置でも止まらない・一度だけ完了・古い callback は何もしない・timer を放す） | `src/app/runtime/{scheduler,runtime,notify,permission}.test.ts` |
| 未実装の種類を成功扱いにしない（「準備中」） | `src/app/store/pending.test.ts`、`e2e/privacy-pending.spec.ts` |
| 本番ビルドに開発用の機能（表示テスト・見本で試す・テスト用エンジン）が出ない | `e2e/production.spec.ts`（`vite preview` に対して） |
| 何も起きなければ何もしない: 待っている間に描き直すのは実際に動いているものだけ、通信・描画フレームなし、操作は関係のない所へ伝わらない、開け閉めで増えない（#30） | `e2e/idle.spec.ts`（[idle](./idle.md)） |
| 見た目の再現度（SSIM ≥ 0.95 かつ差分率 ≤ 5%、画面ごと） | `npm run vrt`（[vrt.md](./vrt.md)） |

## 4. まだ人が見る決まり（自動にできていない）

次のものは道具で判定できていない。レビューで見る。自動にできたらこの表から2章へ移す。

| 決まり | 見るところ | 自動にするなら |
| --- | --- | --- |
| 見本・模擬を本物に見せない（送れた・ダウンロードした・答えた、と言わない） | 文言・トースト・帯 | 種類ごとの e2e で「成功の文が出ない」を足す（`e2e/tools2.spec.ts`・`ai.spec.ts` が見本） |
| 許可のお願いは明示の操作からだけ | `askPerm` を呼ぶ場所 | `watch` の中から `askPerm` を呼ぶときは「設定パネルが開いていて、その配置が選ばれている」の判定を通す、を lint 化 |
| モデルの状態とウィジェットの状態を混ぜない（P2e の指摘） | 状態の型と文言 | 状態の型を軸ごとに分ける（`localai/engine.ts` の `available` と、モデルの状態） |
| プロトタイプと変えた所は `deferred.md` に理由つきで書く | PR の差分 | 再現度テストで覆い隠しを足したら `vrt.md` の該当節が変わっていること、を S 系のチェックにする |
| コミットの末尾2行・PR の本文の決まり | コミット・PR | commit-msg のフックにする（今は無い） |

## 例外の足し方

1. まず、決まりを守る形（共有の層を使う）で書けないかを考える。
2. どうしても要るときは、ESLint なら `eslint.config.mjs` の「Device seams」のブロック、構造チェックなら `scripts/check-rules.mjs` の `EXCEPTIONS` に**1行と理由**を足す。
3. この文書の該当の表にも1行足す。
