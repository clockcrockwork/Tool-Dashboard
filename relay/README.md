# 中継（Cloudflare Workers）: RSS と受け渡し

ダッシュボードの RSS ウィジェット（設定「データ」を「中継」にしたとき）が使う、小さな中継です。多くのサイトのフィードには CORS が無く、ブラウザから直接は読めません。この中継がダッシュボードの代わりにフィードを取り、そのまま返します。決まりの一覧は [docs/lgd/p4.md「P4d RSS」](../docs/lgd/p4.md) にあります。

- `GET <中継の URL>/feed?url=<フィードの URL>` → フィードの中身（XML）。フィードを読むのはダッシュボードの側（`src/widgets/rss/xml.ts`）です。
- RSS のためのデータベースや保存先は持ちません。フィードを中継に残すこともありません。
- 同じ中継が受け渡し（端末どうしの送受信）の部屋も受け持ちます（下の「受け渡し」）。

## 立て方

1. Cloudflare のアカウントを用意し、`relay/` で `npx wrangler login` を実行します。
2. `wrangler.toml` の `ALLOWED_ORIGINS` に、自分のダッシュボードのオリジンを入れます。`,` で区切ると複数入れられます。
   - 例: `ALLOWED_ORIGINS = "https://dash.example.com, http://localhost:5173"`
   - 空のままでは、どのページからも使えません。`*` も使えません。
   - このリポジトリのように公開の場所では、自分の URL を書かずに `npx wrangler deploy --var "ALLOWED_ORIGINS:https://dash.example.com"` で渡せます（[docs/lgd/deploy.md](../docs/lgd/deploy.md) 3章）。
3. `npx wrangler deploy` を実行します。表示された URL（例: `https://lgd-relay.<あなたの名前>.workers.dev`）が中継の URL です。
4. ダッシュボードで RSS ウィジェットの設定を開き、「データ」を「中継」にします。「中継の URL」に 3 の URL を入れ、フィードを足します。
5. 受け渡しにも使うときは、それぞれの端末の「端末をつなぐ」の「中継サーバー」に 3 の URL を入れます。

設定シートには、`ALLOWED_ORIGINS` に入れるオリジン（そのページのオリジン）も出ます。

## 誰でも使える中継にしないための決まり

| 決まり | 中身 |
| --- | --- |
| 許すオリジン | `ALLOWED_ORIGINS` にあるオリジンからのリクエストだけ取ります。ほかのページには 403（印 `origin`）を返し、取りに行きません |
| 取りに行く先 | http・https の公開のホスト名だけです。IP アドレス、localhost、`.local`・`.internal` などの内向きの名前、ドットの無い名前、80・443 以外のポート、利用者名つきの URL は断ります（400） |
| リダイレクト | 3 回までです。行き先も同じ決まりで確かめます |
| 上限 | 1MB（413）、8 秒（504） |
| 中身 | フィード（RSS・Atom・RDF）に見えないもの（HTML など）は返しません（415） |
| 送るもの | Cookie や認証の情報は送りません。User-Agent は `LGD-Relay/1` で始まります |
| 印 | どの応答にもヘッダー `x-lgd-relay` を付けます。ダッシュボードはこれで、中継からの応答かどうかと、断られた理由を見分けます |

`Origin` ヘッダーはブラウザ以外からなら偽れます。そのため、許すオリジンはブラウザで他人のページから使われないための守りで、それ以上ではありません。ブラウザ以外からの利用も止めたいときは、Cloudflare の Rate Limiting や WAF のルールを足してください。中継は内向きのアドレスを断りますが、名前が内向きのアドレスを指す場合（DNS）は、Cloudflare の側でも内側のネットワークには届きません。

## 試し方

```bash
npx vitest run relay
```

`relay/relay.test.ts` が、オリジン・取りに行く先・リダイレクト・上限・中身の決まりを確かめます。手元で動かすときは `npx wrangler dev` を使い、ダッシュボードの「中継の URL」に `http://localhost:8787` を入れます（http はこの端末の中継だけ使えます）。そのときは `ALLOWED_ORIGINS` に、手元のダッシュボードのオリジン（例: `http://localhost:5173`）を入れます。

## 受け渡し（端末どうしの送受信）

決まりの一覧は [docs/lgd/p4.md「P4g 受け渡し」](../docs/lgd/p4.md) にあります。

- `GET <中継の URL>/share/ice` → `{ "iceServers": [...] }`。端末どうしを直接（WebRTC）つなぐための STUN です。`wrangler.toml` の `ICE_SERVERS`（`,` 区切り、`stun:` だけ）で変えられ、空なら Cloudflare の公開の STUN（`stun:stun.cloudflare.com:3478`）です。
- `GET <中継の URL>/share/link/<64桁の16進>?d=<印>`（WebSocket）: ペアリングした2台の部屋。直接つながらないときに中身を運び、相手が閉じていれば預かります。
- `GET <中継の URL>/share/pair/<64桁の16進>?d=<印>`（WebSocket）: ペアリングの最中の部屋（6桁のコードから作ります）。2つまで、預かりなし。

部屋は Durable Object（`ShareRoom`）です。`wrangler.toml` の `[[durable_objects.bindings]]` と `[[migrations]]` はそのまま使います（無料のプランでも使える SQLite の Durable Object）。許すオリジンは RSS と同じ `ALLOWED_ORIGINS` です。

| 決まり | 中身 |
| --- | --- |
| 中継が知ること | 部屋の名前（鍵から作ったハッシュ）、窓口の印（端末と部屋から作ったハッシュ）、預かり中の暗号文だけです。中身・端末の名前・鍵は知りません（端末どうしで暗号化しています） |
| 預かり | 相手が部屋に居ないときだけ。1件 400,000 字、1部屋 30件・4,000,000 字まで、24時間。相手が受け取ったら消します。期限が過ぎたものも消します |
| 部屋の窓口の数 | ペアリングの部屋は2つまで、ペアリングした2台の部屋は6つまで（ほかは閉じます） |
| 道が違うとき | 部屋の名前・印の形が違えば 400、WebSocket でなければ 426、Durable Object が無ければ 501 です |

手元では `npx wrangler dev` で RSS と同じく `http://localhost:8787` を「中継サーバー」に入れて試せます（2台目の端末から使うときは、その端末から届く URL にしてください。http はこの端末の中継だけ使えます）。

```bash
npx vitest run relay
```

`relay/share.test.ts` が、部屋の決まり（相手の有無・シグナリング・運ぶ・預かる・24時間・上限）と道を確かめます。
