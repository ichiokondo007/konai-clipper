# Linux（GNOME Wayland）でのクリップボード取得方式の検証

検証日: 2026-12-06 / Electron 45.6.1 / Fedora, GNOME Wayland セッション（XWayland あり）
検証スクリプト: `scripts/spike-capture.cjs`（`npx electron scripts/spike-capture.cjs [フラグ]`。ウィンドウなし・400ms ポーリング）

## 採用方式

**XWayland で起動する。`--ozone-platform=x11` を Electron の起動引数（コマンドラインフラグ）として渡す。**
コード内の `app.commandLine.appendSwitch('ozone-platform', 'x11')` では効かなかった（下表 b2）。
そのため Task 7 / Task 12 では、Linux 向けの起動経路（npm scripts、`electron-builder` の .desktop の `Exec`、パッケージ後の起動ラッパー）のすべてで引数として渡すこと。

## 結果（フォーカスのあるウィンドウなし、ウィンドウ数 0）

| 起動方式 | wl-copy テキスト（Wayland ネイティブ） | xclip テキスト（X11） | text/uri-list（ファイル風） | image/png（スクショ風） | 2 回目以降の変化検知 |
|---|---|---|---|---|---|
| (a) `--ozone-platform=wayland` | 取れない | 取れない | 取れない | 取れない | 初期値(空)のみ。以後変化なし |
| (b) CLI `--ozone-platform=x11` | 取れた | 取れた | 取れた | 取れた（`image/png`） | 取れた（one→two→three すべて検知） |
| (b2) コード内 `appendSwitch('ozone-platform','x11')` | 取れない | 取れない | 取れない | 取れない | (a) と同じ挙動。実質 Wayland で起動している |
| (b3) 環境変数 `ELECTRON_OZONE_PLATFORM_HINT=x11` / `--ozone-platform-hint=x11` | 取れない | 取れない | 取れない | 取れない | 同上（ヒントは無視される） |
| (c) `wl-paste --watch` | 動かない | - | - | - | `Watch mode requires a compositor that supports the data-control protocol` |

(b) の生ログ抜粋（text 部分）: `wl-text-one` → `wl-text-two` → `x11-text-one` → `x11-text-two` → `file:///etc/hostname\r\n`（types に `text/uri-list`）→ png（types が `image/png`）→ `wl-text-three`。

## 注意点・重要な発見

- **Electron 45 の `clipboard` は非同期（Promise）API に変わっている。** `clipboard.availableFormats()` / `readText()` の同期版は存在しない（`availableFormats is not a function`）。現在あるのは `read(): Promise<ClipboardItem[]>`（`item.types` で形式一覧）、`readText()`（Promise）、`has(mime)`、`write`、`writeText`、`clear`、`selection`（Linux）。画像・URI リストは `read()` の `ClipboardItem.getType(mime)`（Blob）で取る想定。計画書や Task 7 の同期 API 前提は修正が必要。
- `read()` の types には `electron application/osclipboard;format="TARGETS"` のような内部用の疑似タイプが混ざる。履歴の形式判定では `text/plain` `text/uri-list` `image/png` `text/html` 等の MIME だけを見ること。
- Wayland ネイティブ（a）ではフォーカスのないアプリは別アプリのクリップボードを読めず、空のまま変わらない（エラーも出ない）。サイレントに失敗するので、起動方式を誤ると気付きにくい。
- (a) では `--ozone-platform=wayland` が Vulkan と非互換というエラーログも出る（無関係だが参考）。
- (b) の XWayland 経由では、Wayland ネイティブのアプリ（wl-copy）からのコピーも XWayland のクリップボードブリッジ越しに検知できた。
- 画像コピー時、`text` は空になる。画像とテキストの判別は types で行う。

## このシミュレーションで証明できていないこと

- 実アプリ（GNOME Text Editor、Firefox、Nautilus、GNOME スクリーンショット UI）からのコピーは未確認。`wl-copy` / `xclip` による代替で、GUI を操作できないため。特に Nautilus の `x-special/gnome-copied-files` 形式は未検証。
- XWayland ブリッジは「Wayland クライアントが現在の選択を保持している間」の変化を検知できることは確認したが、コピー元アプリが終了した後の内容保持（クリップボードの消失）は検証していない。
- 長時間稼働での取りこぼし、巨大データ（大きな画像）、ポーリング間隔（400ms）より短い連続コピーは未検証。
- GNOME のバージョン・ほかの Wayland コンポジタ（KDE 等で data-control が使える環境）での挙動は未検証。
- 通知領域・トレイ常駐時に window が一つもない状態での挙動は確認済みだが、ウィンドウが一度表示された後に隠れた場合は未確認。
