# konai-clipper

Windows と Linux 向けのクリップボード履歴マネージャーです。コピーしたものを自動で記録し、Shift を 2 回押すと呼び出せます。カードを選んで Enter を押すとコピーし直され、ウィンドウが閉じるので、そのまま別のアプリに貼り付けられます。

## できること（フェーズ 1）

- テキスト・コード・URL・色コード・画像（スクリーンショット）・ファイルのコピーを、種類ごとのカードで履歴に残す
- 同じ内容を何度コピーしても 1 枚のまま先頭に来る
- ブラウザや Office からコピーした書式付きテキスト（HTML / RTF）は、書式ごと保存して貼り戻せる
- ファイルは「ファイルとして」コピーし直す（Nautilus やエクスプローラーに貼るとファイルがコピーされる）
- 日本語の部分一致で検索できる（例:「議事」「ミーティング」）
- `Space` で全画面プレビュー、`Delete` で削除（取り消し可）
- ダーク / ライト / OS に従う、のテーマ切替
- トレイに常駐し、ログイン時に自動起動する。二重起動はしない

## キー操作

| キー | 動作 |
|---|---|
| `Shift` 2 回（300ms 以内） | 呼び出し（Windows / Linux X11）。設定で `Ctrl+Shift+V` にも変更できる |
| `↑↓←→` / `hjkl` | カードの移動（`hjkl` は検索欄にフォーカスがないとき） |
| `/` | 検索欄へ（検索欄で `↓` を押すとカード一覧へ戻る） |
| `Enter` | 選択中のカードをコピーしてウィンドウを閉じる |
| `Alt+1` 〜 `Alt+9` | 先頭 9 件を即コピー |
| `Space` | プレビュー（`←→` で前後、`Esc` で閉じる、`Enter` でコピー） |
| `Delete` | 選択中のカードを削除（確認なし。トーストの「元に戻す」で取り消し） |
| `Tab` | 履歴 / スニペットのタブ切替 |
| `Esc` | 検索をクリア / ウィンドウを閉じる |

## Linux

### ビルド

Node.js（LTS）が必要です。

```sh
npm install
npm run dist:linux     # dist/konai-clipper-<version>.AppImage ができる
```

### Gear Lever で取り込む

1. [Gear Lever](https://flathub.org/apps/it.mijorus.gearlever) で `dist/konai-clipper-<version>.AppImage` を開き、「Unlock」→ アプリメニューに取り込む。
2. 取り込み後はアプリメニューから起動する。トレイにアイコンが出る。
3. 自動起動は、起動のたびに `~/.config/autostart/konai-clipper.desktop` を書き直すので、AppImage を Gear Lever が移動した先を指す。トレイメニューの「ログイン時に起動」で切り替えられる。

AppImage を直接実行してもよいです。

### GNOME ではトレイに拡張機能が必要

GNOME Shell は標準ではトレイアイコンを表示しません。「AppIndicator and KStatusNotifierItem Support」拡張機能を入れてください（Fedora なら `gnome-shell-extension-appindicator`）。入れていなくてもアプリは動き、`--toggle`（下記）でウィンドウを開閉できます。

### Wayland での呼び出し

GNOME Wayland では、アプリからキー入力を監視できないので Shift 2 回押しは使えません。代わりに GNOME のカスタムショートカットで `--toggle` を呼び出します。

1. 「設定 → キーボード → キーボードショートカット → カスタムショートカット」で追加する。
2. 名前: `konai-clipper`、コマンド: `<AppImage のパス> --toggle`、ショートカット: 好きなキー（例 `Super+V`）。

常駐中の konai-clipper にウィンドウの開閉を伝えるだけなので、起動済みであれば即座に動きます。

### Wayland でのクリップボード取得

GNOME Wayland では、フォーカスのないアプリは他のアプリのクリップボードを読めません。konai-clipper は XWayland で動かす（`--ozone-platform=x11` を起動引数に渡す）ことで、これを避けています。

- Gear Lever / アプリメニューからの起動と、自動起動は、この引数つきで起動します。
- 引数なしで起動された場合は、自分で引数をつけて起動し直します。このとき AppImage を一時展開するため、起動に少し時間がかかり、`/tmp` に展開先が残ります（終了すると消えます）。
- 検証内容の詳細は [docs/notes/linux-clipboard-capture.md](docs/notes/linux-clipboard-capture.md) にあります。

## Windows

**WSL の中ではなく、Windows 側の Node.js で**ビルドしてください。

必要なもの:

- Node.js（LTS）
- Visual Studio Build Tools（ワークロード「C++ によるデスクトップ開発」）

```powershell
npm install
npm run dist:win     # dist\ にインストーラー（NSIS）ができる
```

## 設定

トレイのメニューから、テーマ・呼び出しキー・ログイン時の起動・記録の一時停止を切り替えられます。設定は `settings.json` に保存されます。

| OS | 場所 |
|---|---|
| Linux | `~/.config/konai-clipper/settings.json` |
| Windows | `%APPDATA%\konai-clipper\settings.json` |

| 項目 | 既定値 | 意味 |
|---|---|---|
| `theme` | `"system"` | `"system"`（OS に従う）/ `"dark"` / `"light"` |
| `hotkeyMode` | `"double-shift"` | `"double-shift"` / `"accelerator"` |
| `accelerator` | `"CommandOrControl+Shift+V"` | `hotkeyMode` が `"accelerator"` のときの組み合わせキー |
| `maxItems` | `10000` | 履歴の最大件数（超えた分は古いものから削除） |
| `maxDays` | `90` | 履歴を残す日数（超えたものは削除） |
| `paused` | `false` | `true` の間は記録しない |
| `autostart` | `true` | ログイン時に起動する |

履歴・画像・サムネイルも同じフォルダに保存されます（`clipper.db`、`images/`、`thumbs/`）。

## デバッグ

環境変数 `KONAI_DEBUG=<ファイル>` を付けて起動すると、起動・呼び出し・記録などの動きをそのファイルに追記します（X11 での再起動後は標準出力が使えないため）。

```sh
KONAI_DEBUG=/tmp/konai.log ./konai-clipper-0.1.0.AppImage
```

## 既知の制約

- **Wayland では Shift 2 回押しが使えません。** GNOME のカスタムショートカットに `<AppImage のパス> --toggle` を登録してください（上記）。
- **短い 1 行のコードは、コードではなくテキストと判定されることがあります。**
- **gif / webp / bmp のファイルは、サムネイルが表示されないことがあります。**
- **パスワードマネージャーの「記録しない」印は、Linux では効かない場合があります。** パスワードがカードとして残ってしまったら、`Delete` で消してください。
- 実アプリ（Nautilus・Firefox・GNOME のスクリーンショット）以外のコピー元や、GNOME 以外のデスクトップは十分に検証できていません。

## ロードマップ

- 第 2 段階: スニペット（昇格・新規作成・フォルダ・タグ・テンプレート変数・`Ctrl+S`・`Ctrl+B`）とピン留め
- 第 3 段階: URL のリンクプレビュー（OGP）
- 第 4 段階: Windows 実機での仕上げ（パスワードマネージャーの印、インストーラー、WSL 運用確認）と除外アプリ設定

設計は [docs/superpowers/specs/2026-12-06-konai-clipper-design.md](docs/superpowers/specs/2026-12-06-konai-clipper-design.md) にあります。

## ライセンス

[MIT](LICENSE)
