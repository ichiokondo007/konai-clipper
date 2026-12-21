# 設定画面と呼び出しキー 設計書

- 作成日: 2026-12-22
- 状態: ユーザーの「おすすめで進めてください」（2026-12-22）を受けて確定。整理機能 ②（タグ・編集）より先に行う
- 判断基準（ユーザー指定）: **利用者の使い勝手**。説明を読まないと使えない機能は作っても使われないので、そうならない形にする。うまく行かなければ立ち止まって作り直す

## 目的（なぜ）

Fedora GNOME（Wayland）では呼び出しキーが何も登録されず、README を読んで GNOME の設定を自分で触らないとアプリを呼び出せない。また上限件数・テーマなどの設定はトレイと settings.json にしか無く、トレイは GNOME では拡張機能が無いと見えない。

## ゴール / 非ゴール / アンチゴール

- ゴール
  1. **何もしなくても呼び出しキーが動く**:
     - GNOME Wayland: 初回起動時に既定キー `Ctrl+Alt+V` をアプリが GNOME のショートカットに登録する。
     - Windows・Linux X11: 今までどおり Shift 2 回で呼び出す。
  2. 初回起動時に「呼び出しキーは ○○ です（設定で変えられます）」と画面に 1 回だけ出す。
  3. アプリの中の設定画面で、呼び出しキーを「変更」→ キーを押す、の 2 操作で変えられる。使えないキー・ほかと重なるキーは、その場で理由を出す。
  4. 設定画面で次を変えられる。変更はすぐ反映し、保存ボタンは無い。
     - 履歴の上限件数・保存日数。減らして消える項目があるときは、件数を先に見せて確認する。
     - 履歴を消す（キーワードに一致するもの / すべて）。ピンとスニペットは消さず、元に戻せる。
     - テーマ、ログイン時に起動、記録の一時停止。
  5. 記録を一時停止しているあいだは、タイトルバーに「記録停止中」と出す。押すと再開する。
- 非ゴール（今回は作らない）
  - Clipboard Indicator にある追加ショートカット（プライベートモード切替・履歴消去・前後の項目）
  - 記録しないアプリ・キーワードの指定（パスワード対策）
  - KDE・sway など GNOME 以外の Wayland での自動登録（手順とコマンドのコピーボタンで案内する）
  - GNOME 拡張機能が使っているキー（例: Clipboard Indicator の `Super+Z`）との重なりの検出
- アンチゴール
  - 利用者の GNOME 設定を壊す・ほかのショートカットを上書きする・重複登録する
  - 利用者が GNOME 側で消したショートカットを、起動のたびに勝手に作り直す
  - 確認なしに履歴を元に戻せない形で消す
  - 既存の機能（Shift 2 回、`--toggle`、トレイ、整理機能 ①）が壊れる

## 呼び出しキー

### 動き方（環境ごと）

| 環境 | 仕組み | 既定 | 設定画面で選べるもの |
|---|---|---|---|
| Windows / Linux X11 | uiohook（Shift 2 回）か globalShortcut | Shift 2 回 | 「Shift を 2 回」か「キーの組み合わせ」 |
| Linux Wayland + GNOME | GNOME のカスタムショートカット → `<起動コマンド> --toggle` | `Ctrl+Alt+V` | キーの組み合わせのみ（Shift 2 回は OS の制限で使えない、と画面に書く） |
| その他の Wayland | 登録しない | なし | 「OS の設定でこのコマンドをショートカットに登録してください」とコマンドのコピーボタン |

### GNOME の登録（`src/main/hotkey/gnome.ts`）

- `gsettings` コマンドを `execFile` で呼ぶ。テストでは実行関数を差し替える。
- 自分用の場所は `/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/konai-clipper/`。名前は `konai-clipper`。
- 起動時の流れ（Linux + Wayland + `XDG_CURRENT_DESKTOP` に GNOME を含み、gsettings が動くとき）:
  1. 一覧（`custom-keybindings`）から自分のショートカットを探す。自分の場所か、コマンドに `--toggle` と `konai-clipper`（`konaiclipper`・`konai_clipper`・`konai clipper` も可。大文字小文字は区別しない）を含むもの。README の手順で手動登録したものも採用する。konai-draw など、ほかの konai-* アプリの `--toggle` は採用しない。
  2. 見つかってコマンドが今の起動コマンドと違う（AppImage の場所が変わった）ときは、コマンドだけ直す。キーはそのまま。見つかったら（手動登録を採用したときも）`gnomeShortcutOffered = true` にする。あとで GNOME 側で消されても作り直さない。
  3. 見つからず、まだ 1 度も自動登録していない（設定の `gnomeShortcutOffered` が false）とき:
     - 既定候補 `Ctrl+Alt+V` → `Super+Shift+V` → `Ctrl+Alt+C` の順に、GNOME のほかのキーと重ならない最初のものを登録する。
     - `gnomeShortcutOffered = true` にする。
  4. 見つからず、自動登録済みのときは、利用者が消したとみなして何もしない。設定画面には「未登録」と「登録する」ボタンを出す。
- 重なりの検出:
  - 次のスキーマのキー（`<…>` を含む値）と、ほかのカスタムショートカットを読み、同じ組み合わせがあればその相手を返す。画面には GNOME の内部名を出さない。よく重なるキーは日本語名（`toggle-message-tray` →「通知一覧を開く」など。`src/shared/shortcut.ts` の対応表）、カスタムは利用者が付けた名前で「GNOME の『○○』と同じキーです。別のキーを選んでください」と出す。対応表に無いキーは「GNOME のほかのショートカットと同じキーです。別のキーを選んでください」と出す。
    - `org.gnome.desktop.wm.keybindings`
    - `org.gnome.shell.keybindings`
    - `org.gnome.mutter.keybindings`
    - `org.gnome.mutter.wayland.keybindings`
    - `org.gnome.settings-daemon.plugins.media-keys`
  - 比較は大文字小文字と修飾キーの順序を無視する。`<Primary>` は `<Control>` と同じに扱う。
- 起動コマンド:
  - `APPIMAGE` があれば `'<APPIMAGE>' --toggle`。
  - パッケージ版なら `'<execPath>' --toggle`。
  - 開発実行では登録しない。ただし環境変数 `KONAI_SHORTCUT_TEST=1` のときは `'<execPath>' '<appPath>' --toggle` で登録する（確認用）。
  - パスに空白があっても動くよう単一引用符で囲む。
- gsettings の失敗（コマンドが無い・スキーマが無い）は投げずに「その他の Wayland」扱いにする。

### キーの組み合わせ（`src/shared/shortcut.ts`、純粋関数）

- キーボードイベントを Electron の accelerator 形式（例 `Control+Alt+V`）に変える。
  - Ctrl・Alt・Super のどれか 1 つ以上と、ふつうのキー 1 つが必要。Shift は追加の修飾としてのみ使える。
  - F1〜F24 だけは修飾なしでも可。
  - 文字キーは `e.code`（`KeyV` → `V`、`Digit1` → `1`）で決め、キー配列に左右されないようにする。Space・矢印・Enter 以外の記号は使えない。
- 理由付きのエラー:
  - 修飾キーが無い → 「Ctrl・Alt・Super のどれかと一緒に押してください」
  - 修飾キーだけ → 何もしない（押し続けを待つ）
  - 使えないキー → 「このキーは使えません」
- GNOME 形式との相互変換: `Control+Alt+V` ↔ `<Control><Alt>v`。`Super` ↔ `<Super>`、`Space` ↔ `space`、`F8` ↔ `F8`。
- 表示用: `Ctrl + Alt + V`。Windows では Super を `Win` と表示する。

### 記録中の保護

設定画面でキーを押して記録しているあいだは、呼び出し（ホットキー・`--toggle`・Shift 2 回）を無視する。今の呼び出しキーを押してもウィンドウが閉じない。記録の終了・設定画面を閉じる・ウィンドウを隠すで解除する。

### 状態（`HotkeyStatus`）

```ts
interface HotkeyStatus {
  env: 'native' | 'gnome' | 'manual'
  mode: 'double-shift' | 'accelerator'   // gnome / manual では常に 'accelerator'
  accelerator: string | null            // gnome で未登録なら null
  ok: boolean                           // 今そのキーで呼び出せる見込みか
  problem?: 'taken' | 'gnome-missing' | 'unavailable'
  command: string                       // manual 用。コピーして OS に登録する
}
```

`setHotkey({mode, accelerator})` の結果:
- `{ ok: true, status }`
- `{ ok: false, reason: 'invalid' }`
- `{ ok: false, reason: 'conflict', with: '<GNOME の項目名>' }`
- `{ ok: false, reason: 'taken' }`: globalShortcut が登録を断った
- `{ ok: false, reason: 'unavailable' }`

失敗したときは前のキーに戻す。

## 設定画面

### 開き方（どれからでも 1 操作）

- タイトルバー左側の ⚙（ツールチップ「設定」）
- `Ctrl+,`
- トレイの「設定…」。トレイの「呼び出しキー」サブメニューは「設定…」に置き換える。表示名がずれるため

ウィンドウ全体を覆うパネルで開く（プレビューと同じ考え方）。`Esc` か「← 戻る」で一覧に戻る。ウィンドウを出し直すたびに閉じる（呼び出しキーで出したら、いつも一覧が出る。トレイの「設定…」は表示のあとに開く）。キーボードだけで操作できる（Tab 移動、見出しは h2）。

### 構成

```
← 戻る                      設定
─ 呼び出しキー ─────────────────────────
  ( ) Shift を 2 回   (•) キーの組み合わせ  [ Ctrl + Alt + V ] [変更]   ← Windows / X11
  ✓ Ctrl + Alt + V で呼び出せます                                       ← 状態行（緑 / 警告）
  GNOME: 「GNOME のショートカットに登録しています。Shift 2 回は Wayland では使えません」
  [既定に戻す]
─ 履歴 ─────────────────────────────────
  保存する件数 [10000] 件   保存する日数 [90] 日
  いま 3,210 件（ピン・スニペットは数に含めず、消えません）
─ 履歴を消す ───────────────────────────
  [キーワード（空ならすべて）      ]   一致: 12 件  例: 「git status」「…」
  [12 件を消す]
─ 記録と表示 ───────────────────────────
  [ ] 記録を一時停止（コピーしても履歴に残しません）
  テーマ (•) OS に従う ( ) ダーク ( ) ライト
  [x] ログイン時に起動
```

### 振る舞い

- 呼び出しキー:
  - 「変更」を押すと、ボタンが「キーを押してください（Esc で取消）」に変わり、次の組み合わせを記録する。
  - 記録したらすぐ適用する。成功すると状態行が「✓ ○○ で呼び出せます」になる。
  - 失敗すると状態行に理由を出し、前のキーのまま。
    - conflict: 「GNOME の『{名前}』と同じキーです。別のキーを選んでください」
    - taken: 「このキーはほかのアプリが使っています」
    - invalid: 上の組み合わせのエラー文言
  - 「既定に戻す」:
    - Windows / X11 では Shift 2 回に戻す。
    - GNOME では候補順に空いている既定キーを登録する。
  - GNOME で未登録のときは「呼び出しキーが登録されていません」と「登録する」ボタン（既定キーを登録）を出す。
  - その他の Wayland では、コマンドと「コピー」ボタンを出す。文言は「OS のキーボード設定で、このコマンドをショートカットに登録してください」。
- 件数・日数:
  - 入力欄の確定（Enter / フォーカスを外す）で反映する。
  - 範囲は件数 100〜100000、日数 1〜3650。範囲外は確定時に端の値へ丸め、丸めたことを欄の下に出す。
  - 新しい値で今すぐ消える項目が N 件（N > 0）あるときは確認ダイアログを出す。
    - 文言: 「今ある履歴のうち N 件が削除されます。ピンとスニペットは残ります。」
    - ボタン: 「削除して変更」/「キャンセル」。キャンセルしたら欄を元の値に戻す。
  - 変更すると、本体ですぐ自動削除を 1 回走らせて一覧を更新する。
- 履歴を消す:
  - 入力に応じて（200ms 待って）一致件数と例（最大 3 件のタイトル）を出す。
  - 一致はメインの検索欄と同じ規則で、対象は履歴タブのピン以外。スニペットは対象外。
  - ボタンは件数入り（「12 件を消す」）。0 件のときは押せない。
  - キーワードありのときは確認なしで論理削除し、「12 件を消しました [元に戻す]」のトーストを出す（60 秒以内なら戻せる）。
  - キーワード空（すべて）のときは、確認ダイアログ「履歴 N 件をすべて消します。ピンとスニペットは残ります。」のあとに同じトーストを出す。
- 一時停止・テーマ・自動起動: その場で反映する。トレイと設定画面はどちらで変えても互いに反映する（本体から `settings:changed` を送る）。

### タイトルバー

- 一時停止中は、タイトルの横に「⏸ 記録停止中」ボタン（ツールチップ「押すと記録を再開します」）を出す。押すと再開する。

### 初回のお知らせ

- 起動して最初に一覧を開いたとき、設定の `hotkeyNoticeShown` が false なら情報トーストを 1 回出す（8 秒）。
  - 文言: 「呼び出しキーは {キー} です」 + 「設定で変更」ボタン。
  - GNOME で未登録なら「呼び出しキーが未登録です」 + 「設定を開く」。
- 出したら `hotkeyNoticeShown = true` にする。

## データ・設定の変更

- `Settings` に `gnomeShortcutOffered: boolean`（既定 false）と `hotkeyNoticeShown: boolean`（既定 false）を足す。
- 既存利用者の扱い:
  - settings.json があり、この 2 つが無い既存利用者も、初回扱いでお知らせを 1 回出す。
  - GNOME では、手動登録が無ければ 1 回自動登録する。手動登録（README の手順）があれば採用する。
- `accelerator` の既定を `CommandOrControl+Shift+V` から `Control+Alt+V` に変える。`Ctrl+Shift+V` は多くのアプリの「書式なしで貼り付け」とぶつかるため。保存済みの値はそのまま使う。
- DB の変更は無し。

## IPC（追加）

| チャネル | 中身 |
|---|---|
| `hotkey:status` | `HotkeyStatus` |
| `hotkey:set` | `{mode, accelerator?}` → 上の結果 |
| `hotkey:reset` | 既定に戻す → 結果 |
| `hotkey:recording` | `boolean`。記録中の保護の切り替え |
| `settings:update` | `Partial<Pick<Settings, 'theme'\|'paused'\|'autostart'\|'maxItems'\|'maxDays'\|'hotkeyNoticeShown'>>`（検証して丸める） |
| `history:retentionPreview` | `{maxItems, maxDays}` → 今すぐ消える件数 |
| `history:clearPreview` | `keyword` → `{count, samples: string[]}` |
| `history:clear` | `keyword` → 消した id の配列（論理削除） |
| `items:restoreMany` | `ids` → 戻す |
| `settings:changed`（本体 → 画面） | 新しい `Settings` |

## 使い勝手の確認（テスト観点）

各タスクのテストと、最後の実機確認で必ず確かめる。

- U1 初めての人が何もしなくても呼び出せる。初回にキーが画面に出る（GNOME は自動登録、Windows は Shift 2 回）。
- U2 設定はタイトルバーの ⚙・`Ctrl+,`・トレイのどれからでも 1 操作で開ける。⚙ にはツールチップがある。
- U3 キーの変更は「変更」→ キーを押す、の 2 操作で済む。押したキーがその場で表示され、失敗は理由付きで出て、前のキーが生きている。
- U4 消す操作は、件数を先に見せる。元に戻せない削除（上限変更）は確認を挟み、戻せる削除（履歴を消す）はトーストで戻せる。
- U5 変更はすぐ反映され、保存ボタンを探さなくてよい。
- U6 画面の言葉だけで意味が分かる（「accelerator」「uiohook」などの内部用語を出さない）。
- U7 キーボードだけで開く・移動する・閉じるができる。`Esc` で一覧に戻る。
- U8 一時停止中であることが常に見え、1 操作で戻せる。

## 影響と順番

- 整理機能 ②（タグ・編集）の計画（`docs/superpowers/plans/2026-12-21-organize-2-tags-edit.md`）は、この設定画面のあとに行う。
- ②の Task 1（App.tsx の整理）と重ならないよう、設定画面は `SettingsPanel` に閉じ込め、App.tsx への追加は開閉とお知らせだけにする。
