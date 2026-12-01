# CUE20

友達に好きな曲の20秒を、ひとことで共有する日本語の Web アプリです。ストーリーをめくったり、新着のノートから選んだりできます。

公開 URL は [GitHub Pages の CUE20](https://takenokodomo.github.io/cue20/) です。投稿と「あとで聴く」を使うときは、Googleでログインしてニックネームを設定します。閲覧者にはニックネームが表示されます。

## 公開構成

GitHub Pages の `main` / `docs` で公開しています。Google ログインと Firestore のデフォルトデータベース（東京）を設定済みです。投稿はログインなしで閲覧でき、投稿と保存は Google ログインが必要です。サンプル投稿はありません。

## 別の Firebase プロジェクトに接続する場合

1. Firebase で既存または新規のプロジェクトを開き、Web アプリを登録します。Web アプリの公開用構成から `apiKey`、`authDomain`、`projectId`、`appId` を控えます。
2. Authentication のログイン方法で Google を有効にし、承認済みドメインに `takenokodomo.github.io` を追加します。ポップアップで Google アカウントを選びます。
3. Cloud Firestore のデフォルトデータベースを作成します。`firebase.json`、`firestore.rules`、`firestore.indexes.json` があるディレクトリから `npx -y firebase-tools@latest deploy --only firestore --project <PROJECT_ID>` を実行し、ルールとインデックスを反映します。投稿は閲覧可能で、保存一覧は本人の Google アカウントだけが読めます。
4. 公開用構成を `CUE20_FIREBASE_CONFIG` に JSON で設定し、`node scripts/build-pages.mjs` を実行します。出力先 `dist-pages/` の内容を公開リポジトリの `docs/` にコピーして `main` へプッシュします。GitHub の Pages の配信元は `main` の `/docs` に設定します。
5. `https://takenokodomo.github.io/cue20/` を開いて Google ログイン、投稿、別アカウントでの閲覧と保存を確認します。友達にはこの URL を共有します。

GitHub Pages が配信するのは画面です。Firebase の Web 用構成だけをブラウザに置きます。サービスアカウントの秘密鍵は、このサイトのビルドには不要です。

## 試聴と歌詞

YouTube の投稿は20秒の公式埋め込みで試聴できます。共有できる音声ファイルの HTTPS URL は音声プレイヤーで再生します。歌詞は曲名とアーティスト名から LRCLIB を検索し、試聴中の行を強調します。音源の版が違って歌詞がずれる場合は、`[1:12] 歌詞の行` の形式で手入力できます。 [LRCLIB API](https://lrclib.net/docs)

## ローカル開発

Node.js 24 以上で `node scripts/dev.mjs` を実行すると、[ローカル開発版](http://127.0.0.1:4173/)を開けます。`node --test` で投稿・保存・20秒再生のテスト、`node scripts/build.mjs` で既存の Sites 向けビルドを実行します。ローカル SQLite、既存 Sites の D1、GitHub Pages 版の Firestore のデータはそれぞれ別です。
