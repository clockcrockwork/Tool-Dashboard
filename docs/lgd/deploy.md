# α版の置き方（Cloudflare Pages）

ビルドした `dist/` を Cloudflare Pages に置く手順と、決めたこと。置いたあとに実機で確かめることは [alpha-test](./alpha-test.md)、中継（RSS・受け渡し）の立て方は [relay/README.md](../../relay/README.md)。

- 配信するのは静的なファイルだけです。記録と設定は開いた端末の中に残り、置き場所には送りません。
- URL を知っている人は誰でも開けます。開いた人には空の新しいダッシュボードが出るだけで、ほかの人の記録は見えません。
- **記録は URL（オリジン）ごとに別です。** あとで名前やドメインを変えると、前の記録は新しい URL に出ません。変えるときは、全体の設定の「書き出し（コピー）」で移します。

## 1. 最初のつなぎ込み（利用者が1回だけ）

1. Cloudflare のアカウントを用意し、リポジトリの一番上で次を実行します。`<名前>` は URL（`https://<名前>.pages.dev`）になります。使われている名前だと少し変わるので、表示された URL を控えます。

   ```bash
   npx wrangler@4.175.0 login
   npx wrangler@4.175.0 pages project create <名前> --production-branch main
   ```

2. 手元から1回置き、確かめます。全部 `OK` なら開けます。

   ```bash
   npm ci && npm run build
   npx wrangler@4.175.0 pages deploy dist --project-name <名前> --branch main
   npm run check:deploy -- https://<名前>.pages.dev --wait 120
   ```

`pages deploy` の最後に、その回だけの URL（`https://<英数字>.<名前>.pages.dev`）が出ます。**それは開かず、いつも `https://<名前>.pages.dev` を開きます。** オリジンが違うので、そこで書いた記録やホーム画面に置いたアプリは本来の URL に出ず、新しい版も届かず、中継にも断られます。

ここまでで実機の確認を始められます。自動で置くのは次の 2 です。

## 2. main に入ったら自動で置く

1. Cloudflare の「My Profile」→「API Tokens」で Custom Token を作ります。権限は **Account / Cloudflare Pages / Edit** の1つだけにします。
2. GitHub のリポジトリの Settings → Environments で `alpha` を作り、「Deployment branches and tags」を `main` だけにします。この環境の Environment secrets に、下の表の2つを入れます。
3. Settings → Secrets and variables → Actions の **Variables** に、下の表の2つを入れます。

| 名前 | 種類 | 値 |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | 環境 `alpha` の secret | 1 で作ったトークン |
| `CLOUDFLARE_ACCOUNT_ID` | 環境 `alpha` の secret | Cloudflare のアカウント ID |
| `CLOUDFLARE_PAGES_PROJECT` | リポジトリの variable | プロジェクトの `<名前>`。**これが空の間は、配信のジョブは動きません** |
| `CLOUDFLARE_PAGES_URL` | リポジトリの variable | `https://<名前>.pages.dev`。空なら、置いたあとの確認を飛ばします |

配信のジョブは `.github/workflows/check.yml` の `deploy` です。main への push（PR のマージ）で `check` と `browser` が両方通ったときだけ動きます。手で置き直すときは、Actions の「Tool-Dashboard checks」で「Run workflow」を main に対して押します（同じ確認をしてから置きます）。トークンはこのジョブだけが読み、PR のジョブからは読めません。

## 3. 中継をつなぐ（RSS・受け渡しを使うとき）

中継は許したオリジンからだけ使えます。リポジトリは公開なので、自分の URL は `wrangler.toml` に書かず、置くときに渡します。

```bash
cd relay
npx wrangler@4.175.0 deploy --var "ALLOWED_ORIGINS:https://<名前>.pages.dev"
```

次に置き直すときも同じ `--var` を付けます（付けないと空に戻り、どこからも使えなくなります）。URL の最後に `/` は付けません。

## 4. 新しい版と、前の版へ戻すこと

- 新しい版を置くと、開いている人には「新しい版があります」の帯が出ます。押すまで入れ替わりません（[p3](./p3.md)「P3c PWA」）。
- 前の版へ戻すときは、Cloudflare の Workers & Pages → プロジェクト → Deployments で、前の版の「Rollback to this deployment」を選びます。戻した版も「新しい版」として届きます。
- 問題の直しが main に入ると、次の配信で上書きされます。

## 5. 決めたことと理由

| 項目 | 決めたこと | 理由 |
| --- | --- | --- |
| 置き方 | Direct Upload（GitHub Actions から `wrangler pages deploy`） | CI が通ったものだけを置くため。あとで Pages の Git 連携へは切り替えられない（切り替えるならプロジェクトを作り直す） |
| ページの移動 | Pages は `/index.html` を `/` へ 308 で移す。Service Worker は、移動の印を外した写しをしまう | 移動した応答をそのまましまうと、ブラウザがページとして受け取らず、**2回目から開けなくなる**（2026-12-24 に `wrangler pages dev` で見つけて直した） |
| 無いファイル | `public/404.html` を置き、404 を返す | 無いと Pages はどの URL にもページを 200 で返す。古い版の部品を取りに行ったとき、Service Worker が HTML をスクリプトとしてしまう |
| ヘッダー | `public/_headers`: `nosniff`、`Referrer-Policy: same-origin`（リンク先にこの URL を知らせない）、`frame-ancestors 'self'`（ほかのサイトの枠に入れさせない）、`X-Robots-Tag: noindex`（α版は検索に出さない） | 一般に公開するときは `noindex` を外す |
| キャッシュ | Pages の既定（毎回 ETag で確かめる）のまま | 2回目からは Service Worker がしまったものを使うので、長い期限を付けても速くならない |
| COOP・COEP | 付けない | 利用者の決定（2026-12-21、[p4](./p4.md)「P4f ローカルAI」） |
| アプリ全体の CSP | まだ入れない（`frame-ancestors` だけ） | スクリプトの枠・AI の Worker と wasm・利用者が入れる中継の URL を通す形を決めてから（[deferred](./deferred.md)） |
| 先に取らないもの | `_headers` と `404.html` は Service Worker の一覧に入れない | どちらも 200 で取れず、1つでも取れないと Service Worker の準備が失敗する |
| プレビュー | PR ごとのプレビューは作らない | オリジンが変わり、記録も中継の許可も別になるため |

- e2e の本番ビルドのサーバー（`e2e/support/prod-server.mjs`）は、上の 308・404・ヘッダーを Pages と同じにしてある。`public/_headers` に `/*` 以外の規則を足すと、このサーバーが止まって知らせる。
- 手元で本物に近い形を見るときは、`npm run build` のあと `npx wrangler@4.175.0 pages dev dist`。
- wrangler の版は書いてある版に固定している。Dependabot は見ないので、上げるときは手で（公開から7日以上たった版。`.github/dependabot.yml` の待ち期間と同じ）、`check.yml` とこの文書をそろえる。
- Cloudflare Access で URL ごとに鍵をかける形は確かめていない。Service Worker の更新やマニフェストの取得がログイン画面に置き換わるおそれがある。
- Cloudflare は、新しく作る静的サイトには Workers（Static Assets）を勧めている（2026-12-24 に公式の資料で確認）。Pages も使えるので、利用者の決定どおり Pages にしている。

## 6. うまくいかないとき

| 症状 | 見る所 |
| --- | --- |
| `check:deploy` の「同じ版」が NG | まだ行き渡っていない（少し待つ）か、手元の `dist/` が置いた版と違う（同じコミットで `npm run build`） |
| 配信のジョブが飛ばされる（Skipped） | 変数 `CLOUDFLARE_PAGES_PROJECT` が空か、main 以外で動いた |
| 配信のジョブが認証で落ちる | トークンの権限（Cloudflare Pages / Edit）、アカウント ID、2つが環境 `alpha` に入っているか |
| 前の版のまま変わらない | 帯の「再読み込み」を押す。「あとで」を選んだときは、このアプリのタブとウィンドウをすべて閉じて開き直す |
| 書いた記録が出ない・新しい版が来ない | 開いているのが `https://<名前>.pages.dev` か（英数字が前に付いた URL は、その回だけのもの） |
| 中継につながらない | 中継の `ALLOWED_ORIGINS` と、開いている URL が一字ずつ同じか（`https://`、最後の `/` なし） |
