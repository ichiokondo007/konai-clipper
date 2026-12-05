# konai-clipper 第1段階（履歴の記録・閲覧・コピー）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 常駐してクリップボード履歴（テキスト・コード・URL・色・画像・ファイル）を SQLite に記録し、Shift 2 回押しで呼び出したカード画面から検索・プレビュー・コピー・削除ができ、AppImage として毎日使える状態にする。

**Architecture:** Electron のメインプロセスがクリップボードを監視して SQLite（better-sqlite3 + Drizzle、FTS5 trigram）に保存する。画面（React + Tailwind）は preload の `window.clipper` API だけを通して検索・コピー・削除を行い、DB を直接触らない。OS 依存の部分（ファイルの読み書き、キー監視、自動起動）は小さなモジュールに閉じ込め、判定ロジックは純粋関数にしてテストする。

**Tech Stack:** Electron 45 / electron-vite 6 / TypeScript / React 19 / Tailwind CSS 4 / better-sqlite3 13 + drizzle-orm 0.45 / highlight.js / uiohook-napi 1.5 / electron-builder 26 / Vitest 5（Electron を Node として実行）+ Testing Library（jsdom）

**Spec:** `docs/superpowers/specs/2026-12-06-konai-clipper-design.md`

**この計画の範囲:** 設計書は 4 段階に分けて実装する。本書は第1段階。
- 第1段階（本書）: 記録・閲覧・検索・プレビュー・コピー・削除、常駐・ホットキー・テーマ、AppImage と README
- 第2段階: スニペット（昇格・新規作成・フォルダ・タグ・テンプレート変数・`Ctrl+S`・`Ctrl+B`）、ピン留め
- 第3段階: URL リンクプレビュー（OGP unfurl）
- 第4段階: Windows 実機での仕上げ（パスワードマネージャーの印、Windows 版インストーラー、WSL 運用確認）、除外アプリ設定
第1段階のデータ構造は第2段階を見越して `is_snippet` / `is_pinned` 列を最初から持つ（自動削除の対象外判定に使う）。

## Global Constraints

- 対応 OS: Windows 10/11、Linux（X11 と Wayland、GNOME/KDE）。開発機は Fedora / GNOME / Wayland
- 実装言語は TypeScript。`contextIsolation: true`、`nodeIntegration: false`。画面から DB を直接触らない
- 保存はローカルの SQLite のみ。画像は `userData/images/`（原寸）と `userData/thumbs/`（サムネイル）に置き、DB にはパスだけ
- ファイル履歴はパスのみ保存。画像ファイルのサムネイルは 20MB 以下のときだけ作る
- 履歴の自動削除: 件数 10000 件 か 90 日 の先に達したほうで古いものから。`is_snippet` / `is_pinned` は削除しない
- 見た目: ダークのニュートラル 1 色＋アクセント 1 色。カードは「タイトル 1 行・中身数行・種類・時刻」だけ。バッジ・絵文字・タグはカードに出さない。ダーク／ライト／OS に従う、を選べる（既定 OS に従う）
- 選択したら: クリップボードへコピー → ウィンドウを閉じる → 選んだ項目を先頭へ（新規行を作らない）。自動貼り付けはしない
- Shift 2 回押し: 300ms 以内に 2 回、間に他のキーなし
- 検索は数万件で 50ms 以内が目安、日本語の部分一致が効くこと
- 画面の文言は日本語
- 作者の環境に依存するパスや設定をコードに埋め込まない（公開予定、MIT）

## Review Focus

- **大きい画像のコピー（例 5000×5000 のスクリーンショット）**: 監視のたびに画像を丸ごと読み直してハッシュせず、CPU が張り付かないこと → Task 7 に `does not re-hash image when formats and size are unchanged` を追加
- **同じ内容を何度もコピー**: 行が増えず先頭に移るだけ。自分がコピーした直後の変化も新規として記録しない → Task 3 / Task 7 のテスト
- **1〜2 文字の日本語検索（例「議事」「a」）**: trigram は 3 文字未満で効かないので、部分一致に切り替えて結果が出ること → Task 3 `search finds 2-char Japanese query`
- **検索語に FTS の記号（`"`, `*`, `-`, `(`）が入る**: 例外にならず、文字どおりに探すこと → Task 3 `search treats FTS syntax as literal`
- **元ファイルが消えたファイル項目を選ぶ**: 例外にならず、カードはグレー表示＋「見つかりません」。コピーは残っているパスだけで行う → Task 6 / Task 9 のテスト

---

## File Structure

```
package.json / electron.vite.config.ts / electron-builder.yml / tsconfig*.json / vitest.config.ts
LICENSE / README.md
src/shared/types.ts              共有型（Item, ItemKind, SearchQuery, Settings, ClipperApi）
src/main/index.ts                起動・単一インスタンス・--toggle/--hidden の処理
src/main/paths.ts                userData 配下のパス
src/main/db/migrations.ts        SQL マイグレーション（user_version で管理）
src/main/db/connection.ts        openDb()
src/main/db/schema.ts            Drizzle のテーブル定義
src/main/items/repository.ts     項目の保存・先頭移動・検索・削除・復元
src/main/items/retention.ts      自動削除
src/main/clipboard/classify.ts   テキストの種類判定・言語判定・表示タイトル（純粋関数）
src/main/clipboard/snapshot.ts   クリップボードの中身を読み取って ClipSnapshot にする
src/main/clipboard/files.ts      ファイルパスの読み書き（OS 別）
src/main/clipboard/watcher.ts    定期監視・自己書き込みの無視・一時停止
src/main/clipboard/writer.ts     項目をクリップボードへ書き戻す
src/main/images/store.ts         画像とサムネイルの保存・削除
src/main/settings.ts             設定（userData/settings.json）
src/main/window.ts               メインウィンドウの生成・表示・非表示
src/main/tray.ts                 トレイメニュー
src/main/autostart.ts            自動起動（OS 別）
src/main/hotkey/doubleTap.ts     Shift 2 回押し判定（純粋）
src/main/hotkey/index.ts         uiohook / globalShortcut の配線
src/main/ipc.ts                  ipcMain ハンドラ登録
src/preload/index.ts             contextBridge で window.clipper を公開
src/renderer/index.html / main.tsx / App.tsx
src/renderer/theme.css           色トークン（ダーク／ライト）
src/renderer/lib/gridNav.ts      キー移動の計算（純粋）
src/renderer/lib/time.ts         「5分前」表記（純粋）
src/renderer/components/SearchBar.tsx / TabBar.tsx / Rail.tsx / CardGrid.tsx / Card.tsx / PreviewOverlay.tsx / Toast.tsx
src/renderer/hooks/useItems.ts / useKeyboard.ts
tests/main/**.test.ts / tests/renderer/**.test.tsx
docs/notes/linux-clipboard-capture.md   Task 2 の検証結果
```

## 共有型（Task 1 で作り、以降すべてのタスクが使う）

`src/shared/types.ts`:

```ts
export type ItemKind = 'text' | 'code' | 'url' | 'color' | 'image' | 'file'

export interface Item {
  id: number
  kind: ItemKind
  title: string                 // 表示用 1 行
  text: string | null           // プレーンテキスト（text/code/url/color）
  html: string | null
  rtf: string | null
  lang: string | null           // code のときの言語（highlight.js の名前）、不明なら null
  imagePath: string | null      // image の原寸
  thumbPath: string | null      // image / 画像ファイルのサムネイル
  width: number | null
  height: number | null
  filePaths: string[] | null    // file のとき
  filesMissing: boolean         // file のとき、1 つでも存在しなければ true（読み出し時に計算）
  contentHash: string
  createdAt: number             // epoch ms
  lastUsedAt: number            // epoch ms。並び順はこれの降順
  isSnippet: boolean
  isPinned: boolean
}

export interface SearchQuery { text: string; tab: 'history' | 'snippets'; limit: number }

export type ThemeSetting = 'system' | 'dark' | 'light'
export interface Settings {
  theme: ThemeSetting                  // 既定 'system'
  hotkeyMode: 'double-shift' | 'accelerator'   // 既定 'double-shift'
  accelerator: string                  // 既定 'CommandOrControl+Shift+V'
  maxItems: number                     // 既定 10000
  maxDays: number                      // 既定 90
  paused: boolean                      // 既定 false
  autostart: boolean                   // 既定 true
}

export interface ClipperApi {
  search(q: SearchQuery): Promise<Item[]>
  copyItem(id: number): Promise<void>          // コピー → 先頭へ → ウィンドウを閉じる
  deleteItem(id: number): Promise<void>        // 論理削除
  restoreItem(id: number): Promise<void>       // 削除の取り消し
  hideWindow(): Promise<void>
  getSettings(): Promise<Settings>
  fileUrl(path: string): string                // 画像表示用 'clip-file://' URL
  onItemsChanged(cb: () => void): () => void   // 解除関数を返す
  onShown(cb: () => void): () => void          // ウィンドウ表示のたび（検索欄リセット用）
  onThemeChanged(cb: (t: 'dark' | 'light') => void): () => void
}
```

---

### Task 1: プロジェクトの土台（electron-vite + React + Tailwind + テスト環境）

**Files:**
- Create: `package.json`, `electron.vite.config.ts`, `tsconfig.json`, `tsconfig.node.json`, `tsconfig.web.json`, `vitest.config.ts`, `src/shared/types.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/index.html`, `src/renderer/main.tsx`, `src/renderer/App.tsx`, `.gitignore`（既存に追記）
- Test: `tests/main/sqlite-smoke.test.ts`

**Interfaces:**
- Produces: `src/shared/types.ts`（上の「共有型」をそのまま）。npm scripts: `dev`, `build`, `test`, `typecheck`, `dist:linux`, `dist:win`

方針: `npm create @quick-start/electron` の react-ts テンプレート相当の構成で作る（パッケージマネージャーは npm）。better-sqlite3 は Electron 用にビルドし、テストも **Electron を Node として** 動かして同じバイナリを使う（Node 用と Electron 用の 2 種類を持たない）。

- [ ] **Step 1: 依存を入れて土台を作る**

`dependencies`: `better-sqlite3`, `drizzle-orm`, `highlight.js`, `uiohook-napi`。`devDependencies`: `electron`, `electron-vite`, `electron-builder`, `vite`, `@vitejs/plugin-react`, `react`, `react-dom`, `tailwindcss`, `@tailwindcss/vite`, `typescript`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@types/better-sqlite3`, `@types/react`, `@types/react-dom`。
`postinstall`: `electron-builder install-app-deps`。
`test`: `ELECTRON_RUN_AS_NODE=1 electron ./node_modules/vitest/vitest.mjs run`。
`vitest.config.ts`: `tests/renderer/**` は `environment: 'jsdom'`、それ以外は `node`。

- [ ] **Step 2: 失敗するテストを書く**

```ts
// tests/main/sqlite-smoke.test.ts
import Database from 'better-sqlite3'
import { test, expect } from 'vitest'
test('better-sqlite3 loads under electron and supports FTS5 trigram', () => {
  const db = new Database(':memory:')
  db.exec(`CREATE VIRTUAL TABLE t USING fts5(x, tokenize='trigram')`)
  db.prepare('INSERT INTO t(x) VALUES (?)').run('議事録テンプレート')
  const rows = db.prepare(`SELECT x FROM t WHERE t MATCH ?`).all('"テンプレ"')
  expect(rows).toHaveLength(1)
})
```

- [ ] **Step 3: `npm test` を実行** — Expected: better-sqlite3 未導入なら FAIL、導入後に PASS（ABI エラーが出たら `npm run postinstall` で Electron 向けに再ビルド）
- [ ] **Step 4: `npm run dev` でウィンドウに「konai-clipper」と表示されることを確認、`npm run typecheck` が通ることを確認**
- [ ] **Step 5: Commit** — `git commit -m "chore: electron-vite + React + Tailwind の土台とテスト環境"`

---

### Task 2: Linux（GNOME Wayland）でのクリップボード取得方式の検証【判断ゲート】

設計書 7.3 の「実機検証のうえ決める」を最初に片付ける。使い捨てのスクリプトで検証し、結果を記録する。製品コードは書かない。

**Files:**
- Create: `scripts/spike-capture.ts`（検証後に削除してよい）, `docs/notes/linux-clipboard-capture.md`

**Interfaces:**
- Produces: `docs/notes/linux-clipboard-capture.md` に「採用方式」を 1 つ明記。Task 7 / Task 12 はこれに従う。

- [ ] **Step 1: 検証スクリプトを書く** — Electron のメインプロセスで、ウィンドウを非表示のまま 400ms ごとに `clipboard.availableFormats()` と `readText()` をログに出す
- [ ] **Step 2: 3 通りの起動で、別アプリ（GNOME Text Editor = Wayland ネイティブ、Firefox、ファイル（Nautilus）、スクリーンショット）からコピーして記録されるか確認する**
  - (a) Wayland ネイティブ（`--ozone-platform=wayland`）
  - (b) XWayland（`--ozone-platform=x11`、またはコード先頭で `app.commandLine.appendSwitch('ozone-platform', 'x11')`）
  - (c) (b) が取りこぼす場合のみ: `wl-paste --watch`（data-control 未対応の GNOME では動かない見込み。動かないことの確認で足りる）
- [ ] **Step 3: 結果を表（起動方式 × コピー元 × 取れた/取れない）で `docs/notes/linux-clipboard-capture.md` に書き、採用方式を決める**
  - 想定: (b) を採用し、アプリ起動時に `app.commandLine.appendSwitch('ozone-platform', 'x11')` を Linux で常に指定する
  - **(a)(b)(c) すべてでフォーカスのない状態の取得ができない場合は、ここで止めてユーザーに報告する**（設計の前提が崩れるため）
- [ ] **Step 4: Commit** — `git commit -m "docs: GNOME Wayland でのクリップボード取得方式の検証結果"`

---

### Task 3: DB と項目リポジトリ（保存・先頭移動・検索・削除・復元）

**Files:**
- Create: `src/main/db/migrations.ts`, `src/main/db/connection.ts`, `src/main/db/schema.ts`, `src/main/items/repository.ts`
- Test: `tests/main/repository.test.ts`

**Interfaces:**
- Consumes: `Item`, `SearchQuery`（Task 1）
- Produces:
  - `openDb(file: string): Db`（`':memory:'` 可。WAL 有効、マイグレーション適用）
  - `type NewItem = Omit<Item, 'id' | 'createdAt' | 'lastUsedAt' | 'isSnippet' | 'isPinned' | 'filesMissing'>`
  - `class ItemRepository { constructor(db: Db, now?: () => number)`
    - `upsert(item: NewItem): { id: number; created: boolean }` — 同じ `contentHash` の未削除行があれば `last_used_at` を更新して `created: false`
    - `markUsed(id: number): void`
    - `get(id: number): Item | null`
    - `search(q: SearchQuery): Item[]` — `last_used_at` 降順
    - `softDelete(id: number): void` / `restore(id: number): void`
    - `purgeDeleted(): string[]` — 物理削除し、消すべき画像・サムネイルのパスを返す
    - `findByHash(hash: string): Item | null`

テーブル `items`: `id, kind, title, text, html, rtf, lang, image_path, thumb_path, width, height, file_paths (JSON), content_hash, search_text, created_at, last_used_at, is_snippet (0/1), is_pinned (0/1), deleted_at (NULL 可)`。`content_hash` に `deleted_at IS NULL` の部分一意インデックス。
`search_text` = `title + text + ファイル名` を連結したもの。FTS5 テーブル `items_fts(search_text, content='items', content_rowid='id', tokenize='trigram')` とトリガで同期。
`filesMissing` は `get`/`search` の結果に対し `fs.existsSync` で計算する（repository 内で行う）。

検索アルゴリズム:
- 空文字 → 条件なしで `tab` に合う行（`history`: `is_snippet = 0`、`snippets`: `is_snippet = 1`）
- 空白で分割した各語について、3 文字以上なら FTS の `"<語>"`（`"` は `""` にエスケープ）で、3 文字未満なら `search_text LIKE '%語%' ESCAPE '\'` で絞る。全語 AND
- `deleted_at IS NULL` は常に条件に入れる

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/main/repository.test.ts
const base = (o: Partial<NewItem> = {}): NewItem => ({ kind: 'text', title: 'hello', text: 'hello', html: null, rtf: null, lang: null,
  imagePath: null, thumbPath: null, width: null, height: null, filePaths: null, contentHash: 'h1', ...o })

test('upsert of same hash bumps lastUsedAt instead of inserting', () => {
  let t = 1000; const repo = new ItemRepository(openDb(':memory:'), () => t)
  const a = repo.upsert(base()); t = 2000
  const b = repo.upsert(base())
  expect(b).toEqual({ id: a.id, created: false })
  expect(repo.get(a.id)!.lastUsedAt).toBe(2000)
  expect(repo.search({ text: '', tab: 'history', limit: 50 })).toHaveLength(1)
})
test('search orders by lastUsedAt desc and markUsed moves to top', ...)
  // 2 件入れ、古いほうを markUsed → 先頭が入れ替わる
test('search finds 3+ char Japanese substring via FTS', ...)
  // text '定例ミーティング議事録' に対し 'ミーティング' で 1 件
test('search finds 2-char Japanese query', ...)
  // 同じ行を '議事' で 1 件
test('search treats FTS syntax as literal', ...)
  // text 'a "quoted" (x) -y*' に対し '"quoted"' と '(x)' と '-y*' でそれぞれ例外なく 1 件、'zzz' で 0 件
test('search ANDs multiple words', ...)
  // 'docker compose' は 'docker compose up' に当たり 'docker run' に当たらない
test('softDelete hides from search, restore brings it back', ...)
test('after softDelete, same content can be inserted as new row', ...)
test('restore is a no-op when a live row with the same hash now exists', ...)
  // softDelete → 同じ内容を upsert（新規行）→ 古い id を restore しても例外にならず、検索結果は 1 件のまま
test('purgeDeleted removes rows and returns image paths', ...)
  // imagePath '/x/a.png', thumbPath '/x/a_t.png' の行を softDelete → purgeDeleted が両方を返し、get が null
test('file item reports filesMissing when a path does not exist', ...)
  // filePaths [既存の一時ファイル, '/no/such/file'] → filesMissing true、filePaths は 2 件のまま
test('search of 20000 rows returns within 50ms', ...)
  // 20000 行入れて 'テンプレ' 検索の所要時間 < 50（CI 揺れを考え 1 回ウォームアップ後に計測）
```

- [ ] **Step 2: `npm test -- tests/main/repository.test.ts` → FAIL（モジュールなし）**
- [ ] **Step 3: `migrations.ts`（`PRAGMA user_version` で順に適用する SQL 配列）、`connection.ts`、`schema.ts`、`repository.ts` を実装**
- [ ] **Step 4: `npm test -- tests/main/repository.test.ts` → PASS**
- [ ] **Step 5: Commit** — `git commit -m "feat: SQLite の項目リポジトリと全文検索"`

---

### Task 4: 自動削除（件数・日数）

**Files:**
- Create: `src/main/items/retention.ts`
- Test: `tests/main/retention.test.ts`

**Interfaces:**
- Consumes: `ItemRepository`, `Db`（Task 3）
- Produces: `prune(db: Db, now: number, opts: { maxItems: number; maxDays: number }): string[]` — 対象行を物理削除し、消すべき画像・サムネイルのパスを返す。論理削除済みの行もここで物理削除する

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('prune keeps newest maxItems non-protected items', ...)
  // 5 件、maxItems 3 → 古い 2 件が消える
test('prune removes items older than maxDays', ...)
  // lastUsedAt が now-91日 の行が消え、now-89日 の行は残る（maxDays 90）
test('prune never removes snippets or pinned items', ...)
  // is_snippet=1 / is_pinned=1 を SQL で立てた古い行は、件数・日数を超えても残る。件数の数え方にも含めない
test('prune returns image and thumb paths of removed rows', ...)
```

- [ ] **Step 2: FAIL を確認** — `npm test -- tests/main/retention.test.ts`
- [ ] **Step 3: `prune` を実装**（件数は `is_snippet = 0 AND is_pinned = 0` の行だけで数える。並びは `last_used_at`）
- [ ] **Step 4: PASS を確認**
- [ ] **Step 5: Commit** — `git commit -m "feat: 履歴の自動削除（件数・日数）"`

---

### Task 5: テキストの種類判定と表示タイトル

**Files:**
- Create: `src/main/clipboard/classify.ts`
- Test: `tests/main/classify.test.ts`

**Interfaces:**
- Produces:
  - `classifyText(text: string): { kind: 'text' | 'code' | 'url' | 'color'; lang: string | null }`
  - `titleFor(input: { kind: ItemKind; text?: string | null; width?: number | null; height?: number | null; filePaths?: string[] | null }): string`

判定順: url（前後空白を除いて 1 行、`^https?://\S+$`）→ color（`^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$`i、または `rgb(a)?(...)` / `hsl(a)?(...)`）→ code（highlight.js の `highlightAuto` で relevance ≥ 5、かつ 2 行以上 または 記号 `{};()=<>` の割合が一定以上。言語は highlightAuto の `language`）→ text。
タイトル: text 系は最初の空でない行を前後空白除去し 80 文字で切る（超えたら末尾 `…`）。image は `画像 1920×1080`。file は 1 件ならファイル名、複数なら `foo.txt ほか 3 件`。

- [ ] **Step 1: 失敗するテストを書く**

```ts
test.each([
  ['https://www.electronjs.org/docs/latest/api/clipboard', 'url'],
  ['  https://example.com/a?b=1  ', 'url'],
  ['see https://example.com', 'text'],
  ['#BD93F9', 'color'], ['#fff', 'color'], ['rgb(189, 147, 249)', 'color'], ['#Docker', 'text'],
  ['お世話になっております。サポート担当です。', 'text'],
  ['import { clipboard } from \'electron\'\nconst x = clipboard.readText();\nexport default x;', 'code'],
  ['SELECT content_type, COUNT(*)\nFROM clipboard_history\nGROUP BY content_type;', 'code'],
])('classifyText(%j) is %s', (input, kind) => expect(classifyText(input).kind).toBe(kind))

test('code gets a language name', () => {
  expect(classifyText('SELECT a, COUNT(*)\nFROM t\nGROUP BY a;').lang).toBe('sql')
})
test('titleFor text uses first non-empty line, cut at 80 chars', ...)
  // '\n\n  ## 議事録\n本文' → '## 議事録'、'あ'.repeat(100) → 'あ'.repeat(80) + '…'
test('titleFor image', () => expect(titleFor({ kind: 'image', width: 1920, height: 1080 })).toBe('画像 1920×1080'))
test('titleFor files', ...)
  // ['/a/foo.txt'] → 'foo.txt'、['/a/foo.txt','/a/b','/a/c','/a/d'] → 'foo.txt ほか 3 件'、Windows 区切り 'C:\\x\\foo.txt' → 'foo.txt'
```

- [ ] **Step 2: FAIL を確認**
- [ ] **Step 3: 実装**（highlight.js は `highlight.js/lib/common` を使う）
- [ ] **Step 4: PASS を確認**（code 判定の閾値はこのテストが通る範囲で決めてよい）
- [ ] **Step 5: Commit** — `git commit -m "feat: クリップボード内容の種類判定と表示タイトル"`

---

### Task 6: クリップボードの読み取り（スナップショット）・画像保存・ファイルパス

**Files:**
- Create: `src/main/clipboard/snapshot.ts`, `src/main/clipboard/files.ts`, `src/main/images/store.ts`, `src/main/paths.ts`
- Test: `tests/main/snapshot.test.ts`, `tests/main/files.test.ts`

**Interfaces:**
- Consumes: `classifyText`, `titleFor`（Task 5）, `NewItem`（Task 3）
- Produces:
  - `interface ClipboardLike { availableFormats(): string[]; readText(): string; readHTML(): string; readRTF(): string; readImage(): { isEmpty(): boolean; getSize(): { width: number; height: number }; toPNG(): Buffer }; readBuffer(format: string): Buffer }`（Electron の `clipboard` がそのまま満たす）
  - `isSecret(formats: string[], cb: ClipboardLike): boolean` — `ExcludeClipboardContentFromMonitorProcessing` がある、`CanIncludeInClipboardHistory` が 0、`x-kde-passwordManagerHint` が `secret` のとき true
  - `fingerprint(cb: ClipboardLike): string` — 安価な変化検出用。形式一覧＋テキスト＋（画像なら幅×高さとファイル形式一覧）から作る。**画像のピクセルは読まない**
  - `readSnapshot(cb: ClipboardLike, deps: { readFiles: () => Promise<string[]>; images: ImageStore }): Promise<NewItem | null>` — 判定順 ファイル → 画像 → テキスト。何も無い・空白だけなら null
  - `parseUriList(s: string): string[]`（`file://` URL をデコードしてパスに。`#` で始まる行は無視）
  - `readFilePaths(cb: ClipboardLike, platform: NodeJS.Platform): Promise<string[]>` — Linux: `text/uri-list`、なければ `x-special/gnome-copied-files`。Windows: 形式に `FileNameW` などファイル形式があるときだけ `powershell -NoProfile -Command "Get-Clipboard -Format FileDropList | % FullName"` を実行（複数ファイル対応のため）
  - `writeFilePaths(paths: string[], platform: NodeJS.Platform): Promise<void>` — Linux: `text/uri-list` と `x-special/gnome-copied-files`（`copy\n` + URL 列）を `clipboard.writeBuffer`。Windows: `Set-Clipboard -Path` を PowerShell で
  - `class ImageStore { constructor(dir: { images: string; thumbs: string }); savePng(png: Buffer, hash: string): { imagePath: string; thumbPath: string; width: number; height: number }; thumbForFile(path: string, hash: string): string | null; remove(paths: string[]): void }` — サムネイルは幅 400px 上限の PNG。`thumbForFile` は画像拡張子（png/jpg/jpeg/gif/webp/bmp）かつ 20MB 以下のときだけ作り、それ以外は null
  - `contentHash` は sha256: text 系は `kind:text`、画像は PNG、ファイルは `file:` + パスを改行で連結

- [ ] **Step 1: 失敗するテストを書く**（`ClipboardLike` の偽物を使う）

```ts
test('files take priority over image and text', ...)
  // formats に text/uri-list と image/png と text/plain、readFiles が ['/tmp/a.txt'] → kind 'file', filePaths ['/tmp/a.txt']
test('image is saved and item points at stored files', ...)
  // readImage が 10×10 PNG（nativeImage は使わず固定の PNG バイト列でよい）→ kind 'image', width 10, imagePath が images ディレクトリ内に存在
test('text keeps html and rtf alongside plain text', ...)
test('whitespace-only clipboard yields null', ...)
test('isSecret detects password manager hints', ...)
  // formats ['ExcludeClipboardContentFromMonitorProcessing'] → true
  // formats ['x-kde-passwordManagerHint'], readBuffer → 'secret' → true
  // formats ['CanIncludeInClipboardHistory'], readBuffer → 4 バイトの 0 → true
  // formats ['text/plain'] → false
test('fingerprint does not call toPNG', ...)
  // toPNG を呼んだら throw する偽物で fingerprint が成功すること
test('thumbForFile skips files over 20MB and non-images', ...)
  // 20MB+1 バイトの .png → null、.txt → null
test('parseUriList decodes percent-encoding and ignores comments', ...)
  // '# comment\r\nfile:///home/u/%E8%AD%B0%E4%BA%8B.txt\r\n' → ['/home/u/議事.txt']
```

- [ ] **Step 2: FAIL を確認** — `npm test -- tests/main/snapshot.test.ts tests/main/files.test.ts`
- [ ] **Step 3: 実装**（画像の縮小・PNG 化は Electron の `nativeImage`。テストは Electron を Node として動かすので `nativeImage` が使えない場合は、`ImageStore` に縮小関数を注入できるようにしてテストでは恒等関数を渡す）
- [ ] **Step 4: PASS を確認**
- [ ] **Step 5: Commit** — `git commit -m "feat: クリップボードの読み取り・画像保存・ファイルパス"`

---

### Task 7: 監視ループと書き戻し

**Files:**
- Create: `src/main/clipboard/watcher.ts`, `src/main/clipboard/writer.ts`
- Test: `tests/main/watcher.test.ts`

**Interfaces:**
- Consumes: `fingerprint`, `isSecret`, `readSnapshot`（Task 6）, `ItemRepository`（Task 3）, Task 2 の採用方式
- Produces:
  - `class ClipboardWatcher { constructor(deps: { cb: ClipboardLike; repo: ItemRepository; read: (cb: ClipboardLike) => Promise<NewItem | null>; onChange: () => void; isPaused: () => boolean }); tick(): Promise<void>; start(intervalMs = 400): void; stop(): void; expectSelfWrite(): void }`
    - `tick`: fingerprint が前回と同じなら何もしない → 一時停止中・`isSecret` なら fingerprint だけ更新して何もしない → `expectSelfWrite` 後の最初の変化なら fingerprint だけ更新して何もしない → それ以外は `read` → `repo.upsert` → `onChange`
    - 起動直後の 1 回目の tick は fingerprint を覚えるだけで記録しない（起動時のクリップボードを二重記録しない）
  - `writeItem(item: Item, deps: { cb: Electron.Clipboard; writeFiles: typeof writeFilePaths }): Promise<void>` — text 系は `cb.write({ text, html?, rtf? })`。image は `nativeImage.createFromPath(imagePath)` を `writeImage`。file は `filesMissing` でも存在するパスだけ書く（全部無ければ何もしない）

- [ ] **Step 1: 失敗するテストを書く**（偽の clipboard と `:memory:` の repo）

```ts
test('first tick only records baseline', ...)
test('new text is recorded once and onChange fires', ...)
test('same content copied again bumps instead of inserting', ...)
test('change right after expectSelfWrite is not recorded', ...)
test('paused and secret contents are not recorded', ...)
test('does not re-hash image when formats and size are unchanged', ...)
  // 同じ画像のまま tick を 10 回 → read の呼び出しは 1 回
```

- [ ] **Step 2: FAIL を確認**
- [ ] **Step 3: 実装**
- [ ] **Step 4: PASS を確認**
- [ ] **Step 5: Commit** — `git commit -m "feat: クリップボード監視ループと書き戻し"`

---

### Task 8: 設定・IPC・preload

**Files:**
- Create: `src/main/settings.ts`, `src/main/ipc.ts`, `src/preload/index.ts`（Task 1 の仮を置き換え）
- Test: `tests/main/settings.test.ts`

**Interfaces:**
- Consumes: `ItemRepository`, `writeItem`, `ClipboardWatcher.expectSelfWrite`
- Produces:
  - `loadSettings(file: string): Settings` — 無い・壊れている・項目が欠けている場合は既定値で補う（既定値は共有型の注記どおり）
  - `saveSettings(file: string, s: Settings): void`
  - `registerIpc(deps: { repo; watcher; writeItem; hideWindow: () => void; getSettings: () => Settings }): void`
    - `items:search` / `items:copy`（`expectSelfWrite` → `writeItem` → `repo.markUsed` → `hideWindow` → `items:changed` 送信）/ `items:delete` / `items:restore` / `window:hide` / `settings:get`
  - preload は `ClipperApi` を `contextBridge.exposeInMainWorld('clipper', api)` で公開。`fileUrl(p)` は `clip-file://` + `encodeURIComponent(p)`
  - メイン側で `protocol.handle('clip-file', ...)` を登録し、`userData/images`・`userData/thumbs` 配下か、DB に記録されたファイルパスのときだけ返す（任意のファイルを読めないようにする）

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('loadSettings returns defaults when file is missing', ...)
  // { theme: 'system', hotkeyMode: 'double-shift', accelerator: 'CommandOrControl+Shift+V', maxItems: 10000, maxDays: 90, paused: false, autostart: true }
test('loadSettings fills missing keys and survives broken JSON', ...)
test('saveSettings then loadSettings round-trips', ...)
```

- [ ] **Step 2: FAIL → Step 3: 実装 → Step 4: PASS を確認**（IPC 配線は Task 14 の手動確認で検証）
- [ ] **Step 5: Commit** — `git commit -m "feat: 設定と IPC / preload API"`

---

### Task 9: 画面（テーマ・タブ・検索欄・レール・カード）

**Files:**
- Create: `src/renderer/theme.css`, `src/renderer/lib/time.ts`, `src/renderer/components/{TabBar,SearchBar,Rail,CardGrid,Card}.tsx`, `src/renderer/hooks/useItems.ts`
- Modify: `src/renderer/App.tsx`, `src/renderer/main.tsx`
- Test: `tests/renderer/card.test.tsx`, `tests/renderer/time.test.ts`

**Interfaces:**
- Consumes: `window.clipper`（`ClipperApi`）, `Item`
- Produces:
  - `relativeTime(ms: number, now: number): string` — `たった今`（60 秒未満）/ `N分前` / `N時間前` / `N日前`（7 日未満）/ それ以上は `M月D日`
  - `<Card item selected onClick />`、`<CardGrid items selectedIndex onSelect columns />`、`useItems(query): { items, reload }`（`onItemsChanged` で再取得、入力ごとに検索）
  - `columnsFor(width: number): 3 | 4` — 1000px 以上で 4

レイアウトは設計書 6.1 の図どおり: 上にタブ（履歴｜スニペット）と検索欄、左に細いレール（第1段階は「すべて」アイコン 1 つ）、中央にカード、下に案内 1 行（`Enter コピー · Space プレビュー · Delete 削除`）。スニペットタブは第2段階まで空状態「スニペットはまだありません」を表示。
色は `theme.css` に CSS 変数で定義（`--bg`, `--surface`, `--card`, `--border`, `--text`, `--muted`, `--accent`）。`:root[data-theme="dark"]` と `:root[data-theme="light"]` の 2 組。アクセントは両方とも同系の紫 1 色。Tailwind からはこの変数を参照する。
カードの中身: text = 先頭 4 行、code = 先頭 4 行の等幅＋highlight.js（`lang` があるときだけ）、color = 色見本＋コード、url = ドメイン＋URL（リンクプレビューは第3段階）、image = サムネイル、file = ファイル名（画像ファイルはサムネイル）、`filesMissing` ならグレー表示＋「見つかりません」。フッターに種類名（テキスト／コード名／URL／色／画像／ファイル）と `relativeTime`。

- [ ] **Step 1: 失敗するテストを書く**

```tsx
test('relativeTime formats', ...)  // 30秒→'たった今'、5分→'5分前'、3時間→'3時間前'、2日→'2日前'、10日→'11月26日'（now=2026-12-06）
test('card shows title, kind label and time, without tags or emoji', ...)
test('code card shows language name in footer', ...)   // lang 'sql' → 'SQL'
test('missing file card is dimmed and says 見つかりません', ...)
test('color card renders swatch with the color', ...)  // style backgroundColor が #BD93F9
test('columnsFor', () => { expect(columnsFor(999)).toBe(3); expect(columnsFor(1000)).toBe(4) })
```

- [ ] **Step 2: FAIL → Step 3: 実装 → Step 4: PASS を確認**
- [ ] **Step 5: `npm run dev` で、コピーしたものがカードとして現れ、ダーク／ライトの両方で読めることを目視確認**（テーマは一時的に `data-theme` を手で切り替えて確認）
- [ ] **Step 6: Commit** — `git commit -m "feat: カード一覧画面とダーク/ライトのテーマ"`

---

### Task 10: キー操作・コピー・削除と取り消し

**Files:**
- Create: `src/renderer/lib/gridNav.ts`, `src/renderer/hooks/useKeyboard.ts`, `src/renderer/components/Toast.tsx`
- Modify: `src/renderer/App.tsx`
- Test: `tests/renderer/gridNav.test.ts`, `tests/renderer/keyboard.test.tsx`

**Interfaces:**
- Consumes: `ClipperApi`, Task 9 のコンポーネント
- Produces: `moveSelection(index: number, key: 'left' | 'right' | 'up' | 'down', columns: number, count: number): number` — 左右は端で止まる（折り返さない）、上下は列数ぶん、範囲外は動かない

キー割り当て（カード一覧にフォーカスがあるとき）: `←→↑↓` と `hjkl` で移動、`Enter` で `copyItem`、`Alt+1〜9` で n 番目を `copyItem`、`Delete` で `deleteItem` してトースト「削除しました 元に戻す」（5 秒、押すと `restoreItem`）、`/` で検索欄へ、`Esc` で `hideWindow`。`Tab` でタブ切替。
検索欄にフォーカスがあるとき: 文字入力は検索、`↓` でカード一覧へ、`Esc` は入力があれば消去・空なら `hideWindow`、`Enter` で先頭（選択中）をコピー。`hjkl` は検索欄では文字として扱う。
ウィンドウ表示のたび（`onShown`）に検索欄を空にしてフォーカス、選択を先頭に戻す。

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('moveSelection', () => {
  expect(moveSelection(0, 'left', 4, 10)).toBe(0)
  expect(moveSelection(3, 'right', 4, 10)).toBe(4)
  expect(moveSelection(9, 'right', 4, 10)).toBe(9)
  expect(moveSelection(1, 'down', 4, 10)).toBe(5)
  expect(moveSelection(7, 'down', 4, 10)).toBe(7)
  expect(moveSelection(5, 'up', 4, 10)).toBe(1)
})
test('Enter copies the selected item', ...)            // 偽の window.clipper で copyItem(選択中 id)
test('Alt+3 copies the third item', ...)
test('Delete deletes and toast undo restores', ...)
test('typing j in search box does not move selection', ...)
test('ArrowDown from search focuses the grid', ...)
test('Escape in empty search hides window', ...)
```

- [ ] **Step 2: FAIL → Step 3: 実装 → Step 4: PASS を確認**
- [ ] **Step 5: Commit** — `git commit -m "feat: キー操作・コピー・削除と取り消し"`

---

### Task 11: Space プレビュー（Quick Look 方式）

**Files:**
- Create: `src/renderer/components/PreviewOverlay.tsx`
- Modify: `src/renderer/App.tsx`, `src/renderer/hooks/useKeyboard.ts`
- Test: `tests/renderer/preview.test.tsx`

**Interfaces:**
- Produces: `<PreviewOverlay item onClose onCopy onPrev onNext />`

画面いっぱいに重ねて表示。image は原寸（ウィンドウに収まるよう縮小）、text/code は全文（code はハイライト、縦スクロール）、color は大きい色見本、url は URL 全体、file はパス一覧（存在しないものに「見つかりません」）。下部にメタ情報（サイズ・形式・`relativeTime`）と案内 `←→ 前後 · Enter コピー · Esc 閉じる`。

- [ ] **Step 1: 失敗するテストを書く**

```tsx
test('Space opens preview of selected item and Escape closes it without hiding window', ...)
test('ArrowRight in preview shows next item', ...)
test('Enter in preview copies the shown item', ...)
test('image preview uses the original image, not the thumbnail', ...)  // img src が fileUrl(imagePath)
```

- [ ] **Step 2: FAIL → Step 3: 実装 → Step 4: PASS を確認**
- [ ] **Step 5: Commit** — `git commit -m "feat: Space キーでのプレビュー"`

---

### Task 12: 常駐（ウィンドウ・トレイ・単一インスタンス・--toggle・自動起動・テーマ連動）

**Files:**
- Create: `src/main/window.ts`, `src/main/tray.ts`, `src/main/autostart.ts`
- Modify: `src/main/index.ts`
- Test: `tests/main/autostart.test.ts`, `tests/main/args.test.ts`

**Interfaces:**
- Consumes: Task 3〜8 のすべて、Task 2 の採用方式（Linux で `ozone-platform=x11` を付けるか）
- Produces:
  - `parseArgs(argv: string[]): { toggle: boolean; hidden: boolean }`
  - `desktopEntry(execPath: string): string` — `[Desktop Entry]` / `Type=Application` / `Name=konai-clipper` / `Exec="<execPath>" --hidden` / `X-GNOME-Autostart-enabled=true`
  - `setAutostart(enabled: boolean): void` — Linux: `~/.config/autostart/konai-clipper.desktop` を書く／消す。`execPath` は `process.env.APPIMAGE ?? process.execPath`（Gear Lever で移動されても起動時に毎回書き直す）。Windows: `app.setLoginItemSettings({ openAtLogin, args: ['--hidden'] })`
  - `createMainWindow(): BrowserWindow`、`toggleWindow(): void`、`showWindow(): void`、`hideWindow(): void`

振る舞い:
- `app.requestSingleInstanceLock()`。2 つ目の起動は `second-instance` で既存側に `--toggle` を伝えて終了（`--toggle` 無しの 2 つ目起動は `showWindow`）
- 起動時: DB を開く → `purgeDeleted` と `prune` を実行して返ったパスの画像を消す → 監視開始 → 以後 1 時間ごとに `prune`。`--hidden` ならウィンドウを出さない
- ウィンドウ: 枠なし、幅 1000×高さ 640 目安、マウスカーソルのあるディスプレイの中央、常に手前、タスクバーに出さない、フォーカスを失ったら隠す、閉じるボタンでは終了せず隠す。表示のたびに `onShown` を送る
- トレイ: アイコンは Linux が `resources/tray.png`（HiDPI は `tray@2x.png` を自動で使う）、Windows が `resources/tray.ico`。ウィンドウのアイコンは `resources/icon.png`。メニューは 「開く」「記録を一時停止」（チェック）「テーマ ▸ OS に従う／ダーク／ライト」「呼び出しキー ▸ Shift 2回／Ctrl+Shift+V」「ログイン時に起動」（チェック）「終了」。変更は `saveSettings` で保存
- テーマ: `nativeTheme.shouldUseDarkColors` と設定から 'dark' | 'light' を決めて `theme:changed` を送る。OS 側の変更（`nativeTheme` の `updated`）にも追従
- 設定画面は第1段階では作らない。件数・日数は `settings.json` を直接編集（README に記載）

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('parseArgs', () => {
  expect(parseArgs(['app', '--toggle'])).toEqual({ toggle: true, hidden: false })
  expect(parseArgs(['app', '--hidden'])).toEqual({ toggle: false, hidden: true })
})
test('desktopEntry quotes exec path and adds --hidden', ...)
  // '/home/u/AppImages/konai clipper.appimage' → 'Exec="/home/u/AppImages/konai clipper.appimage" --hidden' を含む
```

- [ ] **Step 2: FAIL → Step 3: 実装 → Step 4: PASS を確認**
- [ ] **Step 5: `npm run dev` で手動確認**: トレイから開く／隠す、フォーカスを外すと隠れる、別ターミナルから `npx electron . --toggle` 相当で開閉、テーマ切替が即反映、OS のダーク／ライト切替に追従
- [ ] **Step 6: Commit** — `git commit -m "feat: 常駐・トレイ・単一インスタンス・自動起動・テーマ連動"`

---

### Task 13: Shift 2 回押しと組み合わせキー

**Files:**
- Create: `src/main/hotkey/doubleTap.ts`, `src/main/hotkey/index.ts`
- Modify: `src/main/index.ts`
- Test: `tests/main/doubleTap.test.ts`

**Interfaces:**
- Produces:
  - `class DoubleTapDetector { constructor(onTrigger: () => void, windowMs = 300); keyDown(key: 'shift' | 'other', t: number): void; keyUp(key: 'shift' | 'other', t: number): void }`
    - 発火条件: Shift の押して離す（単独、押している間に他キーなし）を 2 回、1 回目を離してから 2 回目を押すまで 300ms 以内。間に他のキーがあればリセット。押しっぱなし（オートリピートの keyDown 連続）は 1 回として扱う
  - `setupHotkey(settings: Settings, toggle: () => void): () => void` — 解除関数を返す
    - `hotkeyMode === 'double-shift'` かつ Wayland でない: `uiohook-napi` の keydown/keyup を Detector に流す（左右 Shift の両方を 'shift'）
    - `hotkeyMode === 'accelerator'`: `globalShortcut.register(settings.accelerator, toggle)`
    - Wayland（`XDG_SESSION_TYPE === 'wayland'`）: どちらのモードでもキー監視は効かないので、何も登録せずログに出す。呼び出しは OS のショートカットに `konai-clipper --toggle` を登録してもらう（README に手順）

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('two clean shift taps within 300ms trigger', ...)   // down0 up50 down200 up250 → 1 回
test('gap over 300ms does not trigger', ...)              // down0 up50 down400 → 0 回
test('other key between taps resets', ...)                // shift tap, 'other' down/up, shift tap → 0 回
test('shift held while typing (Shift+A) does not count as a tap', ...)
test('auto-repeat keydowns count as one press', ...)
test('triple tap triggers once', ...)
```

- [ ] **Step 2: FAIL → Step 3: 実装 → Step 4: PASS を確認**
- [ ] **Step 5: 手動確認（X11 セッション、または Windows がある場合）**: Shift 2 回で開閉、大文字入力で誤発火しない。Wayland では `--toggle` を GNOME の「キーボードショートカット」に登録して開閉できる
- [ ] **Step 6: Commit** — `git commit -m "feat: Shift 2回押しと組み合わせキーでの呼び出し"`

---

### Task 14: パッケージ（AppImage / Windows）・README・LICENSE・通し確認

**Files:**
- Create: `electron-builder.yml`, `LICENSE`, `README.md`（アイコンは用意済み：`build/icon.png`・`build/icon.ico`・`build/icons/`・`resources/icon.png`・`resources/tray*.png`・`resources/tray.ico`・`src/renderer/public/favicon.*`。作り直しは `scripts/generate-icons.sh`）
- Modify: `package.json`

**Interfaces:**
- Consumes: すべて

`electron-builder.yml`: `appId: io.github.konai-clipper`（公開時に見直し）、`productName: konai-clipper`、`asarUnpack` に `better-sqlite3` と `uiohook-napi` のネイティブ部分、`linux.target: AppImage`、`linux.icon: build/icons`、`win.icon: build/icon.ico`、`linux.category: Utility`、`linux.desktop` に `Name` / `Comment` / `StartupWMClass`（Gear Lever の取り込みに必要）、`win.target: nsis`。
`LICENSE`: MIT（著作者名は `git config user.name` の値）。
`README.md`（日本語）: 何ができるか、Linux のビルドと Gear Lever での取り込み、Windows のビルド（**WSL の中ではなく Windows 側の Node で**。Node LTS と Visual Studio Build Tools「C++ によるデスクトップ開発」が必要）、Wayland での呼び出し設定（GNOME の「設定 → キーボード → カスタムショートカット」に `<AppImage のパス> --toggle`）、GNOME Wayland での取得の制約（Task 2 の結果）、キー操作一覧、`settings.json` の場所と項目、パスワードマネージャーの印への対応状況（Linux は記録されうるので `Delete` で消す）。

- [ ] **Step 1: `npm run dist:linux` → `dist/konai-clipper-<version>.AppImage` ができる**
- [ ] **Step 2: Gear Lever で取り込み、起動 → トレイが出る → 再ログイン後に自動起動する（autostart の Exec が Gear Lever の移動先を指している）**
- [ ] **Step 3: 通し確認（受け入れ）** — 以下をすべて手で確認し、結果を PR の説明に書く
  - テキスト・コード・URL・色・スクリーンショット・Nautilus でのファイルコピーがそれぞれ正しい種類のカードになる
  - 同じものを 2 回コピーしても 1 枚のまま先頭に来る
  - 呼び出し → 矢印で選択 → Enter → ウィンドウが閉じ → 別アプリで Ctrl+V で貼れる（ファイルは Nautilus に貼るとファイルがコピーされる）
  - Firefox からコピーした書式付きテキストを LibreOffice に貼ると書式が残る
  - Space プレビュー、←→、Esc、Delete と取り消し、検索（「議事」「ミーティング」）
  - 5000×5000 程度の画像をコピーした後、`top` で CPU が張り付いていない
  - ダーク／ライト／OS に従う の切替
- [ ] **Step 4: Commit** — `git commit -m "build: AppImage / NSIS のパッケージ設定、README と MIT LICENSE"`
