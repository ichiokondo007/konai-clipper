# 整理機能 ①（★ピン・スニペット・区分）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 履歴の項目を ★ でピン止めして先頭にまとめ、スニペットに登録して区分（3 段までの階層フォルダ）で整理し、サイドバーで区分を絞り込めるようにする。

**Architecture:** 既存の `items.is_pinned` / `items.is_snippet` 列をそのまま使い、区分は新しい `folders` テーブル＋ `items.folder_id` で持つ（migration 3）。区分の名前検証・木構造の計算は electron に依存しない共有の純粋関数（`src/shared/folder.ts`）にして、メインと画面の両方で使う。画面のダイアログ（区分の選択・名前入力・確認）はアプリ内のモーダルで、開いている間はグリッドのキー操作を止める。

**Tech Stack:** Electron 45, electron-vite, React 19, Tailwind 4（CSS 変数トークン）, better-sqlite3, Vitest（`npm test`、node / jsdom プロジェクト）

**Spec:** `docs/superpowers/specs/2026-12-20-organize-design.md`（この計画は「実装を 2 回に分ける」の ①。タグ・編集は ② で別計画）

## Global Constraints

- ★ は履歴タブのカードだけ。スニペットに登録するとピンは外れる
- 履歴タブの並び: ピンした項目が先頭（その中は最後に使った順）、その下にピンしていない項目が最後に使った順。種別・検索の絞り込み中も同じ
- ピンを外す・スニペットから外すと、最後に使った日時を「今」にする。スニペット登録の「元に戻す」は登録前のピンと最後に使った日時をそのまま戻す。登録画面で作った区分は残す
- 区分: 3 段まで。名前は前後の空白を除いて 1〜40 文字、`/` を含まない。同じ親の中で同名不可（大文字小文字を区別しない）
- 区分の削除では中のスニペット（下の階層を含む）は消さず「区分なし」に移す。削除の前にアプリ内の確認を出す（ブラウザの `confirm` などは使わない）
- スニペットと同じ内容の再コピーは、今まで通りそのスニペットの日時を更新するだけ（`upsert` を変えない）
- ウィンドウを開くたび: 履歴タブ・種別「すべて」・区分の絞り込みなし・検索欄は空に戻し、選択は「ピンしていない最新の項目」（無ければ先頭）
- キー: `Ctrl+P` ピンの切り替え（履歴タブ）、`Ctrl+S` スニペットに登録…（履歴タブ）/ 区分を変更…（スニペットタブ）
- 既存の `kind`・`contentHash`・`category` の作り方、自動削除の規則（`retention.ts`）は変えない
- 既存のキー操作（Enter / Space / Delete / Tab / 矢印・hjkl / Alt+1〜9 / Shift+F10 / `/` / Esc / Ctrl+B）と、右クリックメニュー・表の変換・プレビュー・固定表示を壊さない
- 画面の文言は日本語。ダーク / ライト両テーマで読めること
- `npm test` と `npm run typecheck` が通ること。ユーザーのプロセスを名前で kill しない。手動確認の起動は `/tmp/claude-1000/` 配下の使い捨て HOME と `--user-data-dir` で行い、`~/.config` と `~/AppImages` に触れない
- 既存の `ClipperApi.setPinned` / `isPinned` はウィンドウの固定表示（📌）のこと。項目のピンは別名（`setItemPinned`）にする

## Review Focus

1. ピンした項目があるときに呼び出しキー → Enter → ピンしていない最新の項目がコピーされる（Task 5 のテストで押さえる）
2. 子の区分とスニペットを持つ区分を削除 → 子の区分も消え、スニペットは全部「区分なし」に残り、件数も合う（Task 2・Task 6 のテスト）
3. 90 日より古い項目のピンを外す / スニペットから外す → 直後の自動削除で消えない（Task 3 のテスト、`prune` を実際に呼ぶ）
4. 区分の名前入力欄で日本語入力・Enter・Space・Delete・j/k を押しても、グリッドの操作（コピー・削除・移動・プレビュー）が起きない（Task 6 のテスト）
5. ファイルマネージャからのファイルや、アプリ外の文字を区分へドロップしても何も起きず、画面も遷移しない（Task 7 のテスト）

---

## File Structure

| ファイル | 役割 |
|---|---|
| `src/shared/types.ts`（変更） | `Folder`、`FolderFilter`、`FolderCounts`、`FolderResult`、`SnippetUndo`、`Item.folderId`、`SearchQuery.folder`、`ClipperApi` の追加 |
| `src/shared/folder.ts`（新規） | `MAX_FOLDER_DEPTH`、`normalizeFolderName`、`folderDepth`、`folderPath`、`subtreeIds`、`subtreeCount`、`folderTree`（純粋関数） |
| `src/main/db/migrations.ts`（変更） | migration 3: `folders` テーブル、`items.folder_id` |
| `src/main/items/folders.ts`（新規） | `FolderRepository`: 一覧・作成・名前変更・削除・件数 |
| `src/main/items/repository.ts`（変更） | ピン・スニペット登録 / 取り消し / 外す・区分の変更、検索の並び順と区分での絞り込み |
| `src/main/ipc.ts`・`src/preload/index.ts`・`src/main/index.ts`（変更） | 新しい API の受け渡し |
| `src/renderer/components/Card.tsx`（変更） | ★ ボタン、ドラッグ開始 |
| `src/renderer/components/Dialog.tsx`（新規） | アプリ内モーダルの枠、`NameDialog`、`ConfirmDialog` |
| `src/renderer/components/FolderPicker.tsx`（新規） | スニペット登録 / 区分の変更で区分を選ぶ画面 |
| `src/renderer/components/FolderSection.tsx`（新規） | サイドバーの「区分」欄（ツリー・件数・＋・右クリック・ドロップ先） |
| `src/renderer/components/Sidebar.tsx`（変更） | 種別の下に `FolderSection` を置く。サイドバー内スクロール |
| `src/renderer/components/ContextMenu.tsx`（変更） | タブごとの追加項目 |
| `src/renderer/components/PreviewOverlay.tsx`（変更） | INFO 欄に「区分」 |
| `src/renderer/hooks/useItems.ts`（変更）・`src/renderer/hooks/useFolders.ts`（新規） | 区分での絞り込み、区分の一覧と件数 |
| `src/renderer/hooks/useKeyboard.ts`（変更） | `Ctrl+P`、`Ctrl+S`、ダイアログ表示中はキーを渡さない |
| `src/renderer/App.tsx`（変更） | 状態（区分の絞り込み・ダイアログ・元に戻すトースト）、開いたときの選択 |
| `README.md`（変更） | 使い方とキー表、ロードマップ |

---

### Task 1: 区分の型と共有の純粋関数

**Files:**
- Modify: `src/shared/types.ts`
- Create: `src/shared/folder.ts`
- Test: `tests/shared/folder.test.ts`

**Interfaces:**
- Produces（`src/shared/types.ts`）:
  ```ts
  export interface Folder { id: number; parentId: number | null; name: string }
  export type FolderFilter = number | 'none'            // 区分の id（下の階層を含む）/ 区分なし
  export interface FolderCounts { byFolder: Record<number, number>; none: number } // 直下のスニペット数（削除済みを除く）
  export type FolderError = 'invalid' | 'duplicate' | 'depth' | 'missing'
  export type FolderResult = { ok: true; folder: Folder } | { ok: false; reason: FolderError }
  export interface SnippetUndo { id: number; wasPinned: boolean; lastUsedAt: number }
  // Item に追加: folderId: number | null   （スニペットの区分。履歴・区分なしは null）
  // SearchQuery に追加: folder?: FolderFilter  （tab が 'snippets' のときだけ効く）
  ```
  `ClipperApi` の追加は Task 4 で行う。
- Produces（`src/shared/folder.ts`）:
  - `MAX_FOLDER_DEPTH = 3`、`MAX_FOLDER_NAME = 40`
  - `normalizeFolderName(raw: string): string | null` — 前後の空白を除く。空・41 文字以上（`[...s].length`）・`/` を含む → `null`
  - `folderDepth(folders: Folder[], id: number): number` — 最上位が 1
  - `folderPath(folders: Folder[], id: number | null): string` — `'Dev/SQL'`。`null` や見つからない id は `''`
  - `subtreeIds(folders: Folder[], id: number): number[]` — 自分を含む
  - `subtreeCount(folders: Folder[], counts: FolderCounts, id: number): number`
  - `folderTree(folders: Folder[]): FolderNode[]`、`interface FolderNode { folder: Folder; depth: number; children: FolderNode[] }` — 同じ親の中は名前順（`localeCompare(b, 'ja')`）

- [ ] **Step 1: 失敗するテストを書く**

```ts
const F: Folder[] = [
  { id: 1, parentId: null, name: 'Dev' }, { id: 2, parentId: 1, name: 'SQL' },
  { id: 3, parentId: 2, name: 'Postgres' }, { id: 4, parentId: null, name: 'あいさつ' }
]
test('normalizeFolderName', () => {
  expect(normalizeFolderName('  SQL ')).toBe('SQL')
  expect(normalizeFolderName('   ')).toBeNull()
  expect(normalizeFolderName('a/b')).toBeNull()
  expect(normalizeFolderName('あ'.repeat(40))).toBe('あ'.repeat(40))
  expect(normalizeFolderName('あ'.repeat(41))).toBeNull()
})
test('depth, path, subtree', () => {
  expect(folderDepth(F, 3)).toBe(3)
  expect(folderPath(F, 3)).toBe('Dev/SQL/Postgres')
  expect(folderPath(F, null)).toBe('')
  expect(subtreeIds(F, 1).sort()).toEqual([1, 2, 3])
  expect(subtreeCount(F, { byFolder: { 1: 2, 3: 5, 4: 1 }, none: 0 }, 1)).toBe(7)
})
test('folderTree nests children and sorts siblings by name', () => {
  const t = folderTree(F)
  expect(t.map((n) => n.folder.name)).toEqual(['Dev', 'あいさつ'])
  expect(t[0].children[0].children[0]).toMatchObject({ folder: { id: 3 }, depth: 3 })
})
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/shared/folder.test.ts` / Expected: FAIL（モジュールが無い）
- [ ] **Step 3: 型と関数を実装する**（`Item.folderId` を足したことで型エラーになる既存のテストのフィクスチャ・`toItem` は `folderId: null` を足して通す。`toItem` は Task 3 で列から読むように直す）
- [ ] **Step 4: 通過を確認** — Run: `npm test && npm run typecheck` / Expected: すべて PASS、型エラーなし
- [ ] **Step 5: Commit** — `git commit -m "feat: 区分の型と木構造の共有関数"`

---

### Task 2: 区分のテーブルとリポジトリ

**Files:**
- Modify: `src/main/db/migrations.ts`
- Create: `src/main/items/folders.ts`
- Test: `tests/main/folders.test.ts`

**Interfaces:**
- Consumes: Task 1 の `Folder`、`FolderResult`、`FolderCounts`、`normalizeFolderName`、`MAX_FOLDER_DEPTH`
- Produces:
  - migration 3（配列の末尾に追加）:
    ```sql
    CREATE TABLE folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX folders_sibling_name ON folders(IFNULL(parent_id, 0), name COLLATE NOCASE);
    ALTER TABLE items ADD COLUMN folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL;
    ```
  - `class FolderRepository { constructor(db: Db, now?: () => number) }`
    - `list(): Folder[]`
    - `create(name: string, parentId: number | null): FolderResult` — 名前が不正 → `invalid`、親が無い → `missing`、親の深さが 3 → `depth`、同名 → `duplicate`
    - `rename(id: number, name: string): FolderResult` — 自分自身と同じ名前（大文字小文字だけ違う場合を含む）への変更は成功
    - `remove(id: number): number` — 子孫ごと削除し、「区分なし」に移ったスニペット（削除済みを除く）の件数を返す。無い id は 0
    - `counts(): FolderCounts` — `is_snippet = 1 AND deleted_at IS NULL` の直下件数

- [ ] **Step 1: 失敗するテストを書く**（`openDb(':memory:')` を使う。項目は `ItemRepository.upsert` で作り、スニペット化と区分の付与はこの時点では生 SQL `UPDATE items SET is_snippet = 1, folder_id = ? WHERE id = ?` で行う）

```ts
test('create validates name, parent, depth and sibling uniqueness (case-insensitive)', () => {
  const f = new FolderRepository(openDb(':memory:'))
  const dev = f.create(' Dev ', null)
  expect(dev).toMatchObject({ ok: true, folder: { name: 'Dev', parentId: null } })
  const devId = (dev as { folder: Folder }).folder.id
  expect(f.create('dev', null)).toEqual({ ok: false, reason: 'duplicate' })
  expect(f.create('dev', devId)).toMatchObject({ ok: true })          // 別の親なら同名可
  expect(f.create('a/b', null)).toEqual({ ok: false, reason: 'invalid' })
  expect(f.create('x', 999)).toEqual({ ok: false, reason: 'missing' })
  const l2 = (f.create('L2', devId) as { folder: Folder }).folder.id
  const l3 = (f.create('L3', l2) as { folder: Folder }).folder.id
  expect(f.create('L4', l3)).toEqual({ ok: false, reason: 'depth' })
})
test('rename keeps rules; renaming to own name with other case succeeds', () => { /* 'Dev'→'DEV' は ok、兄弟と同名は duplicate、'' は invalid、無い id は missing */ })
test('remove deletes the subtree and moves its snippets to 区分なし', () => {
  // Dev > SQL に スニペット 2 件、Dev 直下に 1 件、削除済みスニペット 1 件
  expect(f.remove(devId)).toBe(3)
  expect(f.list()).toEqual([])
  expect(f.counts()).toEqual({ byFolder: {}, none: 3 })  // 削除済みは数えない。スニペットのまま残る
})
test('counts ignores history items and deleted rows', () => { /* 履歴の行・deleted_at のある行は数えない */ })
test('migration 3 keeps existing rows (folder_id null)', () => { /* user_version 2 の DB に行を入れてから openDb し直すと folder_id が null で残る */ })
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/main/folders.test.ts` / Expected: FAIL
- [ ] **Step 3: migration 3 と `FolderRepository` を実装する**（`remove` は 1 トランザクションで、件数を数えてから `DELETE FROM folders WHERE id = ?`。子孫と `folder_id` は外部キーの CASCADE / SET NULL に任せる。`openDb` は `foreign_keys = ON` 済み）
- [ ] **Step 4: 通過を確認** — Run: `npm test` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: 区分のテーブルとリポジトリ"`

---

### Task 3: ピンとスニペットの操作・検索の並び順

**Files:**
- Modify: `src/main/items/repository.ts`
- Test: `tests/main/repository.test.ts`、`tests/main/retention.test.ts`

**Interfaces:**
- Consumes: Task 1 の `SnippetUndo`、`FolderFilter`、Task 2 の `folders` テーブル
- Produces（`ItemRepository` に追加）:
  - `setPinned(id: number, on: boolean): void` — 履歴（`is_snippet = 0`）の未削除行だけ。`on=false` のときは `last_used_at = now` も入れる。すでに同じ状態なら何もしない（日時も変えない）
  - `makeSnippet(id: number, folderId: number | null): SnippetUndo | null` — 履歴の未削除行だけ。`is_snippet = 1, is_pinned = 0, folder_id = folderId`。対象外・区分が無い → `null`（何も変えない）
  - `undoSnippet(u: SnippetUndo): void` — 対象がまだスニペットで未削除なら `is_snippet = 0, folder_id = NULL, is_pinned = u.wasPinned, last_used_at = u.lastUsedAt`。それ以外は何もしない
  - `unsnippet(id: number): void` — スニペットの未削除行だけ。`is_snippet = 0, folder_id = NULL, last_used_at = now`
  - `moveToFolder(id: number, folderId: number | null): boolean` — スニペットの未削除行だけ。区分が無い → `false`
  - `search`: 履歴タブは `ORDER BY is_pinned DESC, last_used_at DESC, id DESC`。スニペットタブは今のまま。`q.folder` が数値なら、その区分と子孫（`WITH RECURSIVE`）の `folder_id`、`'none'` なら `folder_id IS NULL`。履歴タブでは `folder` を無視
  - `toItem` が `folderId` を `folder_id` 列から読む（`COLS` に追加）

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('history lists pinned items first, each group newest first', () => {
  // t=1000 a, t=2000 b, t=3000 c を upsert → a をピン
  expect(repo.search(hist()).map((i) => i.title)).toEqual(['a', 'c', 'b'])
  expect(repo.search({ ...hist(), category: 'text' })[0].title).toBe('a')
})
test('unpinning moves the item to now; pinning twice does not touch lastUsedAt', () => { /* setPinned(a,true) 2 回で lastUsedAt 不変、setPinned(a,false) で lastUsedAt === now */ })
test('makeSnippet moves a history item to snippets, clears pin, and undo restores it exactly', () => {
  // a をピン（lastUsedAt=1000）→ makeSnippet(a, devId)
  expect(u).toEqual({ id: a, wasPinned: true, lastUsedAt: 1000 })
  expect(repo.search(hist()).map((i) => i.id)).not.toContain(a)
  expect(repo.search({ ...hist(), tab: 'snippets' })[0]).toMatchObject({ id: a, isPinned: false, folderId: devId })
  repo.undoSnippet(u!)
  expect(repo.get(a)).toMatchObject({ isSnippet: false, isPinned: true, folderId: null, lastUsedAt: 1000 })
})
test('makeSnippet rejects snippets, deleted rows and missing folders', () => { /* どれも null で、行は変わらない */ })
test('undoSnippet after unsnippet or delete does nothing', () => {})
test('unsnippet returns the item to the top of history', () => { /* lastUsedAt === now、folderId null、履歴の先頭（ピンが無いとき） */ })
test('folder filter includes descendants; none means no folder; history ignores folder', () => {
  // Dev > SQL、Dev 直下 s1、SQL に s2、区分なし s3
  expect(ids({ tab: 'snippets', folder: devId })).toEqual(expect.arrayContaining([s1, s2]))
  expect(ids({ tab: 'snippets', folder: sqlId })).toEqual([s2])
  expect(ids({ tab: 'snippets', folder: 'none' })).toEqual([s3])
})
test('moveToFolder only for snippets and existing folders', () => {})
```

`tests/main/retention.test.ts` に追加:

```ts
test('an old item unpinned or removed from snippets survives the next prune', () => {
  // now=200日目。100日前に作った a をピン、b をスニペット → setPinned(a,false)、unsnippet(b)
  prune(db, now, { maxItems: 10000, maxDays: 90 })
  expect(repo.get(a)).not.toBeNull()
  expect(repo.get(b)).not.toBeNull()
})
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/main/repository.test.ts tests/main/retention.test.ts` / Expected: FAIL
- [ ] **Step 3: 上の関数と `search` の変更を実装する**（`makeSnippet` は区分の存在確認と更新を 1 トランザクションで）
- [ ] **Step 4: 通過を確認** — Run: `npm test` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: ピン・スニペット登録と区分での絞り込み（リポジトリ）"`

---

### Task 4: IPC とプリロード

**Files:**
- Modify: `src/shared/types.ts`、`src/main/ipc.ts`、`src/preload/index.ts`、`src/main/index.ts`
- Test: `tests/main/ipc.test.ts`

**Interfaces:**
- Consumes: Task 2 の `FolderRepository`、Task 3 の `ItemRepository` の追加関数
- Produces（`ClipperApi` に追加。変更系はすべて成功後に `notifyChanged()` を呼ぶ）:
  ```ts
  setItemPinned(id: number, on: boolean): Promise<void>                    // 'items:setPinned'
  makeSnippet(id: number, folderId: number | null): Promise<SnippetUndo | null> // 'items:makeSnippet'
  undoSnippet(u: SnippetUndo): Promise<void>                               // 'items:undoSnippet'
  unsnippet(id: number): Promise<void>                                     // 'items:unsnippet'
  moveToFolder(id: number, folderId: number | null): Promise<boolean>      // 'items:moveToFolder'
  listFolders(): Promise<Folder[]>                                         // 'folders:list'
  folderCounts(): Promise<FolderCounts>                                    // 'folders:counts'
  createFolder(name: string, parentId: number | null): Promise<FolderResult> // 'folders:create'
  renameFolder(id: number, name: string): Promise<FolderResult>            // 'folders:rename'
  deleteFolder(id: number): Promise<number>                                // 'folders:delete'（区分なしへ移った件数）
  ```
  `IpcDeps` に `folders: Pick<FolderRepository, 'list' | 'create' | 'rename' | 'remove' | 'counts'>` を足し、`repo` の `Pick` に Task 3 の関数を足す。
- 画面から来た値の検証: id は正の整数でなければ何もしない（`makeSnippet` は `null`、`moveToFolder` は `false`、`create`/`rename` は `{ ok: false, reason: 'invalid' }`、`deleteFolder` は 0）。`folderId` / `parentId` は正の整数か `null`。`name` は文字列。`undoSnippet` は `{ id: 正の整数, wasPinned: boolean, lastUsedAt: 有限数 }` の形でなければ何もしない。`search` の `folder` は正の整数か `'none'` 以外なら無視

- [ ] **Step 1: 失敗するテストを書く**（今の `setup()` に `folders` の偽物を足す）

```ts
test('organize handlers call the repositories and notify', async () => {
  const s = setup()
  await s.h.setItemPinned(7, true)
  expect(s.repo.setPinned).toHaveBeenCalledWith(7, true)
  expect(s.notifyChanged).toHaveBeenCalled()
})
test('bad ids from the renderer are ignored', () => {
  const s = setup()
  expect(s.h.makeSnippet(-1 as number, null)).toBeNull()
  expect(s.h.makeSnippet(1.5 as number, null)).toBeNull()
  expect(s.h.createFolder(123 as unknown as string, null)).toEqual({ ok: false, reason: 'invalid' })
  s.h.undoSnippet({ id: 7, wasPinned: 'yes' } as unknown as SnippetUndo)
  expect(s.repo.undoSnippet).not.toHaveBeenCalled()
})
test('search drops an invalid folder filter', () => { /* folder: 'x' → repo.search が folder なしで呼ばれる */ })
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/main/ipc.test.ts` / Expected: FAIL
- [ ] **Step 3: ハンドラ・`ipcMain.handle`・プリロード・`index.ts` の `FolderRepository` 生成と受け渡しを実装する**
- [ ] **Step 4: 通過を確認** — Run: `npm test && npm run typecheck` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: ピン・スニペット・区分の IPC"`

---

### Task 5: ★ ピン（カード・キー・右クリック）と開いたときの選択

**Files:**
- Modify: `src/renderer/components/Card.tsx`、`src/renderer/components/CardGrid.tsx`、`src/renderer/components/ContextMenu.tsx`、`src/renderer/hooks/useKeyboard.ts`、`src/renderer/App.tsx`
- Test: `tests/renderer/card.test.tsx`、`tests/renderer/contextMenu.test.tsx`、`tests/renderer/keyboard.test.tsx`、`tests/renderer/organize.test.tsx`（新規。`preview.test.tsx` と同じく `App` を描いて `window.clipper` を偽物にする）

**Interfaces:**
- Consumes: Task 4 の `setItemPinned`
- Produces:
  - `Card` の props に `showPin: boolean`、`onTogglePin: () => void`。★ は下部の「コピー」の右。`aria-label` はピン中「ピンを外す」、それ以外「ピン止め」、`aria-pressed={item.isPinned}`、`tabIndex={-1}`、クリックは `footerButton` で選択・メニューを起こさない。ピン中は塗りつぶしの ★（色はアクセント）
  - `CardGrid` の props に `showPin: boolean`、`onTogglePin: (index: number) => void`
  - `ContextMenu` の props に `tab: Tab`、`onTogglePin: () => void`。履歴タブでは「コピー」の下に「ピン止め」/「ピンを外す」（ヒント `Ctrl+P`）。キーボードの上下移動の対象にも入れる
  - `KeyboardActions` に `togglePinSelected: () => void`、`snippetSelected: () => void`（Task 7 で使う。ここでは空でよい）、`dialogOpen: boolean`（Task 6 で使う）。`Ctrl+P` / `Ctrl+S` は、メニュー・プレビュー・ダイアログが開いていないとき、検索欄でもグリッドでも効く。`e.repeat` は無視
  - `App`: `togglePin(item)` — `setItemPinned(item.id, !item.isPinned)` のあと、選択はその項目を追いかける（再読込後の新しい位置を選ぶ）。`onShown` で `setTab('history')` も行い、選択は「ピンしていない最初の項目」（無ければ 0）。表示直後に一覧が読み直されたときも同じ規則で選ぶ

- [ ] **Step 1: 失敗するテストを書く**

```ts
// card.test.tsx
test('star toggles pin without selecting; hidden when showPin is false', () => {
  renderCard({ isPinned: true }, { onClick, onTogglePin, showPin: true })
  const star = screen.getByRole('button', { name: 'ピンを外す' })
  expect(star.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(star)
  expect(onTogglePin).toHaveBeenCalledTimes(1)
  expect(onClick).not.toHaveBeenCalled()
})
// organize.test.tsx
test('on show, history tab and the newest unpinned item are selected; Enter copies it', async () => {
  items = [item(1, { isPinned: true }), item(2), item(3)]
  // スニペットタブに切り替えておく → onShown のコールバックを呼ぶ
  expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'history' }))
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(2)
})
test('Ctrl+P pins the selected item and the selection follows it to the top', async () => {
  // 2 番目を選択 → Ctrl+P → setItemPinned(2, true)。偽の search が 2 を先頭に返すように変えて onItemsChanged を発火
  expect(selectedCardTitle()).toBe('item-2')
})
test('Ctrl+P does nothing in the snippets tab, in the preview, or with the menu open', () => {})
// contextMenu.test.tsx
test('history menu shows ピン止め / ピンを外す and runs it with Enter', () => {})
```

- [ ] **Step 2: 失敗を確認** — Run: `npm test` / Expected: 新しいテストが FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通過を確認** — Run: `npm test && npm run typecheck` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: ★ ピン止めと、開いたときにピン以外の最新を選ぶ"`

---

### Task 6: アプリ内ダイアログとサイドバーの「区分」欄

**Files:**
- Create: `src/renderer/components/Dialog.tsx`、`src/renderer/components/FolderSection.tsx`、`src/renderer/hooks/useFolders.ts`
- Modify: `src/renderer/components/Sidebar.tsx`、`src/renderer/hooks/useItems.ts`、`src/renderer/hooks/useKeyboard.ts`、`src/renderer/App.tsx`
- Test: `tests/renderer/dialog.test.tsx`（新規）、`tests/renderer/sidebar.test.tsx`、`tests/renderer/organize.test.tsx`

**Interfaces:**
- Consumes: Task 1 の `folderTree`、`subtreeCount`、`folderPath`、`normalizeFolderName`、`MAX_FOLDER_DEPTH`、Task 4 の区分 API
- Produces:
  - `Dialog({ label, onClose, children })` — `role="dialog"`、`aria-modal="true"`、`aria-label={label}`、背景クリックと `Esc` で `onClose`。開いている間、中の入力欄以外へのキーはグリッドへ渡らない（`App` が `dialogOpen` を立て、`useKeyboard` は `Ctrl+B` 以外を素通し）。閉じたらグリッドへフォーカスを戻す
  - `NameDialog({ title, initial, onSubmit: (name: string) => Promise<string | null>, onClose })` — 入力欄と「OK」「キャンセル」。Enter（IME 変換中は除く）で送信。`onSubmit` がエラー文を返したら閉じずに表示
  - `ConfirmDialog({ message, confirmLabel, onConfirm, onClose })`
  - エラー文（`FolderError` → 文言）: `invalid`「1〜40 文字で、/ は使えません」、`duplicate`「同じ名前の区分があります」、`depth`「区分は 3 段までです」、`missing`「区分が見つかりません」
  - `useFolders(): { folders: Folder[]; counts: FolderCounts | null; reload: () => void }` — `onItemsChanged` でも読み直す
  - `useItems(query, tab, category, folder: FolderFilter | null)` — `tab === 'snippets'` のときだけ `folder` を検索に渡す
  - `FolderSection({ folders, counts, selected: FolderFilter | null, onSelect, onCreate(parentId | null), onRename(folder), onDelete(folder), onDropItem(itemId: number, folderId: number | null) })`
    - 見出し「区分」と「＋」（最上位に作成）。行は「区分なし」とツリー。件数は `subtreeCount`（「区分なし」は `counts.none`）。子がある行は ▸/▾ で開閉（初期は開。開閉はメモリだけ）。1 段ごとに 12px 字下げ
    - 行の右クリック → 小さなメニュー「中に区分を作成」（3 段目では出さない）/「名前を変更」/「削除」
    - ドロップは Task 7 で配線する（props だけ用意）
  - `Sidebar` に区分関連の props を足して `FolderSection` を種別の下に置く。閉じた（レール）状態では区分欄を出さない。`nav` は縦にスクロールできる
  - `App`: `folder: FolderFilter | null` の状態。区分を選ぶとスニペットタブに切り替える。履歴タブに切り替えたら `folder` を解除。`onShown` でも解除。削除の確認文:「区分『{name}』と中の区分を削除します。中のスニペット {n} 件は『区分なし』に移ります」（`n` は `subtreeCount`。0 件なら 2 文目を出さない）。削除した区分を選択中なら選択を解除。空表示の文言に「この区分にスニペットはありません」を追加（区分を選んでいて空のとき）

- [ ] **Step 1: 失敗するテストを書く**

```ts
// dialog.test.tsx
test('typing j, Delete, Space and Enter in NameDialog never reaches the grid', async () => {
  // App を描き、区分欄の「＋」→ 入力欄で j / Delete / ' ' を押す → api.deleteItem・copyItem が呼ばれない、選択が動かない
  // Enter → api.createFolder('j…', null)
})
test('NameDialog shows the error and stays open when the name is a duplicate', async () => {
  api.createFolder.mockResolvedValue({ ok: false, reason: 'duplicate' })
  expect(await screen.findByText('同じ名前の区分があります')).toBeTruthy()
})
test('Enter during IME composition does not submit', () => {})
// sidebar.test.tsx
test('folder section shows 区分なし and the tree with subtree counts', () => {
  // Dev(直下 2) > SQL(5) → Dev の件数 7、SQL 5、区分なし 1
})
test('depth-3 folder has no 中に区分を作成 in its menu', () => {})
// organize.test.tsx
test('choosing a folder switches to snippets and filters; switching to history clears it', async () => {
  expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'snippets', folder: 1 }))
})
test('deleting a folder asks first with the snippet count, then calls deleteFolder', async () => {
  expect(screen.getByText('区分『Dev』と中の区分を削除します。中のスニペット 7 件は『区分なし』に移ります')).toBeTruthy()
})
```

- [ ] **Step 2: 失敗を確認** — Run: `npm test` / Expected: 新しいテストが FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通過を確認** — Run: `npm test && npm run typecheck` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: サイドバーの区分欄と区分の作成・名前変更・削除"`

---

### Task 7: スニペットの登録・区分の変更・外す（画面）

**Files:**
- Create: `src/renderer/components/FolderPicker.tsx`
- Modify: `src/renderer/components/Card.tsx`、`src/renderer/components/ContextMenu.tsx`、`src/renderer/components/FolderSection.tsx`、`src/renderer/components/PreviewOverlay.tsx`、`src/renderer/components/Toast.tsx`（必要なら）、`src/renderer/App.tsx`
- Test: `tests/renderer/folderPicker.test.tsx`（新規）、`tests/renderer/organize.test.tsx`、`tests/renderer/contextMenu.test.tsx`、`tests/renderer/preview.test.tsx`

**Interfaces:**
- Consumes: Task 4 の `makeSnippet`・`undoSnippet`・`unsnippet`・`moveToFolder`・`createFolder`、Task 6 の `Dialog`・`NameDialog`・`FolderSection`・`useFolders`
- Produces:
  - `FolderPicker({ title, folders, initial: number | null, onPick: (folderId: number | null) => void, onCreate: (name: string, parentId: number | null) => Promise<FolderResult>, onClose })`
    - 「区分なし」＋ツリー（全部開いた状態）。上下キーで移動、Enter・ダブルクリックで決定。最初の強調は `initial`（無ければ「区分なし」）
    - 「新しい区分…」ボタン: 強調中の区分の中に作る（「区分なし」強調中、または 3 段目強調中は最上位。ボタンの文言に作成先を出す: 「新しい区分（Dev の中）…」）。作れたらその区分を強調
    - タイトル: 履歴「スニペットに登録」、スニペット「区分を変更」
  - 登録の流れ（`App`）: `makeSnippet(id, folderId)` → 結果が `null` なら「登録できませんでした」のお知らせ。成功ならトースト「スニペットに登録しました（{folderPath}）」（区分なしは「（区分なし）」）と「元に戻す」→ `undoSnippet(u)`
  - 元に戻すトーストは 1 枠にまとめる: 削除の取り消しとスニペット登録の取り消しは同じ枠で、新しいほうが前のものを置き換える（`{ id, message, undo }` の状態 1 つ）
  - `ContextMenu`: 履歴タブ「スニペットに登録…」（`Ctrl+S`）。スニペットタブ「区分を変更…」（`Ctrl+S`）と「スニペットから外す」。どちらも削除の上
  - `Ctrl+S`（Task 5 の `snippetSelected`）: 選択中の項目で上の画面を開く
  - スニペットから外す: `unsnippet(id)` → お知らせ「履歴に戻しました」
  - ドラッグ: カードは `draggable`。`dragstart` で `dataTransfer.setData('application/x-konai-item', String(item.id))`。`FolderSection` の行（「区分なし」を含む）は、この型があるときだけ `dragover` で `preventDefault` して強調し、`drop` で `onDropItem(id, folderId)`。履歴の項目 → 登録の流れ（トーストも同じ）、スニペット → `moveToFolder`。ファイルや文字など、この型が無いドロップは何もしない（`dropGuard` はそのまま）
  - `PreviewOverlay` に `folderLabel?: string`。スニペットなら INFO 欄に「区分」行（区分なしは「区分なし」）

- [ ] **Step 1: 失敗するテストを書く**

```ts
// folderPicker.test.tsx
test('arrow keys move, Enter picks; starts on initial', () => {})
test('new folder is created inside the highlighted folder, or at top level for 区分なし / depth 3', async () => {
  expect(screen.getByRole('button', { name: '新しい区分（Dev の中）…' })).toBeTruthy()
})
// organize.test.tsx
test('Ctrl+S → pick Dev → makeSnippet(id, 1), toast with undo calls undoSnippet', async () => {
  api.makeSnippet.mockResolvedValue({ id: 2, wasPinned: false, lastUsedAt: 5 })
  expect(await screen.findByText('スニペットに登録しました（Dev）')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '元に戻す' }))
  expect(api.undoSnippet).toHaveBeenCalledWith({ id: 2, wasPinned: false, lastUsedAt: 5 })
})
test('a new undo toast replaces the delete undo toast', () => {})
test('snippet tab menu: 区分を変更… calls moveToFolder, スニペットから外す calls unsnippet', () => {})
test('dropping a card on a folder registers it; dropping a file does nothing', () => {
  // dataTransfer.types に 'application/x-konai-item' が無い drop → makeSnippet / moveToFolder を呼ばない
})
// preview.test.tsx
test('INFO shows the folder path for snippets', () => {})
```

- [ ] **Step 2: 失敗を確認** — Run: `npm test` / Expected: 新しいテストが FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通過を確認** — Run: `npm test && npm run typecheck` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: スニペットの登録・区分の変更・外す"`

---

### Task 8: README と手動確認

**Files:**
- Modify: `README.md`

- [ ] **Step 1: README を更新する** — 「整理（ピン・スニペット・区分）」の節（★・登録の 3 つの方法・元に戻す・区分の作成 / 名前変更 / 削除・区分なし・開くといつも履歴タブ）、キー表に `Ctrl+P` / `Ctrl+S`、ロードマップで 3 回目の ① を実装済み・② タグと編集を次に
- [ ] **Step 2: ビルドと使い捨て環境での起動確認** — Run: `npm run build`、その後 `/tmp/claude-1000/` 配下の使い捨て HOME と `--user-data-dir` で起動し、項目を入れてピン・登録・区分の作成と削除・ドラッグを一通り行い、スクリーンショットで確認。終わったらその `--user-data-dir` に一致するプロセスだけを止める
- [ ] **Step 3: 全体の確認** — Run: `npm test && npm run typecheck` / Expected: PASS
- [ ] **Step 4: Commit** — `git commit -m "docs: ピン・スニペット・区分の使い方を README に追加"`
