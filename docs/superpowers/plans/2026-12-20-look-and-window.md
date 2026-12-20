# 見た目とウィンドウ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ウィンドウを移動・サイズ変更・固定表示でき、カードを種別の色帯つきにし、8 種別のサイドバーで絞り込み、プレビューに拡大・回転・INFO・保存を付ける。

**Architecture:** 表示用の「種別」（`Category`）を items テーブルの新しい列に保存時に入れ、既存行は起動直後に埋める。絞り込みと件数は SQL で出す。ウィンドウの位置・サイズ、サイドバーと INFO の開閉は settings.json に保存し、固定表示はメインプロセスのメモリだけで持つ。判定や位置計算は electron に依存しない純粋な関数にして単体テストする。

**Tech Stack:** Electron 45, electron-vite, React 19, Tailwind 4（CSS 変数トークン）, better-sqlite3, Vitest（`npm test`、node / jsdom プロジェクト）

**Spec:** `docs/superpowers/specs/2026-12-20-look-and-window-design.md`

## Global Constraints

- 種別は 8 つ、表示名と順序はこの通り: テキスト / CLI / URL リンク / Notion リンク / ファイル / フォルダ / 画像 / その他
- 既存の `kind`（text/code/url/color/image/file）と `contentHash` の作り方は変えない（重複判定・コピーの書き方を変えない）
- ウィンドウの既定サイズ 1000×640、最小 640×420。バーの高さ 32px
- 固定表示は再起動でオフ。固定表示中も Esc・呼び出しキー（フォーカスがあるとき）・コピー・表に変換では閉じる
- 種別名は検索の対象にしない
- 画面の文言は日本語。ダーク / ライト両テーマで読めること
- 既存のキー操作（Enter / Space / Delete / Tab / 矢印・hjkl / Alt+1〜9 / Shift+F10 / `/` / Esc）と 1 回目の右クリックメニュー・表の変換を壊さない
- `npm test` と `npm run typecheck` が通ること。ユーザーのプロセスを名前で kill しない。手動確認の起動は `/tmp/claude-1000/` 配下の使い捨て HOME と `--user-data-dir` で行い、`~/.config` と `~/AppImages` に触れない

## Review Focus

1. 保存されたウィンドウ位置が、外したモニタ上にある / バーが画面の上端より上にある → カーソルのある画面の中央に既定サイズで開く（Task 3 `chooseBounds` のテストで押さえる）
2. 固定表示中に別アプリを触ってから呼び出しキー → 閉じずに前面へ出てフォーカス。フォーカスがあれば閉じる（Task 3 `toggleAction` のテスト）
3. 画像の保存ダイアログを開いた瞬間のフォーカス喪失でウィンドウが閉じない（Task 3 で `suppressBlurHide` の仕組み、Task 6 で保存の流れのテスト）
4. 日本語の文章が「cd を買った」「ls は…」のように既知コマンド名で始まっても CLI にしない（Task 1 `looksLikeCommand` のテスト）
5. 種別で絞り込み中に、その種別の最後のカードを削除しても空表示になり、選択位置やプレビューが壊れない。件数も更新される（Task 5 のテスト）

---

## File Structure

| ファイル | 役割 |
|---|---|
| `src/shared/types.ts`（変更） | `Category`、`CATEGORIES`、`CategoryCounts`、`WindowBounds`、`Item.category`、`SearchQuery.category`、Settings の追加項目、`ClipperApi` の追加 |
| `src/shared/category.ts`（新規） | `CATEGORY_LABELS`（表示名）。メインと画面の両方で使う |
| `src/main/items/category.ts`（新規） | `categoryOf`、`looksLikeCommand`、`isNotionUrl`（純粋関数） |
| `src/main/db/migrations.ts`（変更） | migration 2: `category` 列と索引 |
| `src/main/items/repository.ts`（変更） | 保存時の種別付け、`backfillCategories`、種別での絞り込み、`countByCategory` |
| `src/main/settings.ts`（変更） | `windowBounds` / `sidebarOpen` / `infoOpen` の読み込みと検証 |
| `src/main/window.ts`（変更） | サイズ変更・最小サイズ、位置の保存と復元（`chooseBounds`）、固定表示（`toggleAction`）、保存ダイアログ中の閉じ抑止 |
| `src/main/ipc.ts`・`src/preload/index.ts`（変更） | 件数、UI 設定の更新、固定表示、サイズ変更グリップ、画像の保存 |
| `src/main/index.ts`（変更） | 設定更新の共通化、付け直しの起動、新しい依存の受け渡し |
| `src/renderer/theme.css`（変更） | 種別の色トークン（8 色 × 2 テーマ） |
| `src/renderer/components/TitleBar.tsx`（新規） | ドラッグで移動するバー、📌 |
| `src/renderer/components/ResizeGrip.tsx`（新規） | 右下のサイズ変更グリップ |
| `src/renderer/components/Card.tsx`（変更） | 色帯ヘッダー、下部の削除ボタン |
| `src/renderer/lib/kind.ts`（変更） | `cardDetail`（色帯の補足） |
| `src/renderer/components/Sidebar.tsx`（新規、`Rail.tsx` を置き換えて削除） | 種別の一覧と件数、開閉 |
| `src/renderer/hooks/useItems.ts`（変更） | 種別での絞り込みと件数の取得 |
| `src/renderer/hooks/useKeyboard.ts`（変更） | `Ctrl+B` |
| `src/renderer/components/PreviewOverlay.tsx`（変更）・`src/renderer/lib/zoom.ts`（新規） | 拡大縮小・回転・ドラッグ移動、INFO 欄、保存 |

---

### Task 1: 種別の判定と保存（DB・リポジトリ）

**Files:**
- Create: `src/shared/category.ts`, `src/main/items/category.ts`, `tests/main/category.test.ts`
- Modify: `src/shared/types.ts`, `src/main/db/migrations.ts`, `src/main/items/repository.ts`, `tests/main/repository.test.ts`

**Interfaces:**
- Produces（`src/shared/types.ts`）:
  - `export type Category = 'text' | 'cli' | 'url' | 'notion' | 'file' | 'folder' | 'image' | 'other'`
  - `export const CATEGORIES: readonly Category[]`（上の順）
  - `export type CategoryCounts = Record<Category | 'all', number>`
  - `Item` に `category: Category` を追加
  - `SearchQuery` に `category?: Category`（未指定 = すべて）を追加
- Produces（`src/shared/category.ts`）: `export const CATEGORY_LABELS: Record<Category, string>` = テキスト / CLI / URL リンク / Notion リンク / ファイル / フォルダ / 画像 / その他
- Produces（`src/main/items/category.ts`）:
  - `export function looksLikeCommand(text: string): boolean`
  - `export function isNotionUrl(url: string): boolean`
  - `export function categoryOf(item: { kind: ItemKind; text: string | null; filePaths: string[] | null }, isDir: (path: string) => boolean): Category`
- Produces（`ItemRepository`）:
  - コンストラクタ `constructor(db: Db, now?: () => number, isDir?: (path: string) => boolean)`（既定の `isDir` は `statSync(p).isDirectory()`、例外なら false）
  - `NewItem` は `category` を含まない（`Omit` に `'category'` を追加）。`upsert` が `categoryOf` で付ける
  - `backfillCategories(batch?: number): number`（`category IS NULL` の行を最大 `batch`（既定 500）件埋め、埋めた件数を返す）
  - `countByCategory(tab: 'history' | 'snippets'): CategoryCounts`（削除済みを除く。`all` は合計。0 件の種別も 0 で入る）
  - `search(q)` は `q.category` があれば `category = ?` を AND する

- [ ] **Step 1: `tests/main/category.test.ts` に失敗するテストを書く**

```ts
test('looksLikeCommand: known commands and prompts', () => {
  for (const t of ['kill 5638', 'npm run dist:linux', 'git push origin main', 'sudo dnf install x',
    '$ ls -la', 'PS> Get-ChildItem', 'docker compose up -d\ndocker ps', 'gh repo view --web'])
    expect(looksLikeCommand(t)).toBe(true)
})
test('looksLikeCommand: prose and long text are not commands', () => {
  for (const t of ['cd を買った', 'ls は一覧を出すコマンドです', 'Hello world', 'make it better please and thanks',
    'kill\n'.repeat(6), '訴求', 'view --web'])
    expect(looksLikeCommand(t)).toBe(false)
})
test('isNotionUrl', () => {
  expect(isNotionUrl('https://www.notion.so/team/Page-123')).toBe(true)
  expect(isNotionUrl('https://foo.notion.site/x')).toBe(true)
  expect(isNotionUrl('https://notion.so.evil.com/x')).toBe(false)
  expect(isNotionUrl('https://github.com/x')).toBe(false)
})
test('categoryOf maps kinds', () => {
  const no = () => false, yes = () => true
  expect(categoryOf({ kind: 'code', text: 'const a = 1;\nf(a)', filePaths: null }, no)).toBe('cli')
  expect(categoryOf({ kind: 'text', text: 'npm test', filePaths: null }, no)).toBe('cli')
  expect(categoryOf({ kind: 'text', text: '今日の議事録', filePaths: null }, no)).toBe('text')
  expect(categoryOf({ kind: 'url', text: 'https://www.notion.so/a', filePaths: null }, no)).toBe('notion')
  expect(categoryOf({ kind: 'url', text: 'https://github.com/a', filePaths: null }, no)).toBe('url')
  expect(categoryOf({ kind: 'color', text: '#ff8800', filePaths: null }, no)).toBe('other')
  expect(categoryOf({ kind: 'image', text: null, filePaths: null }, no)).toBe('image')
  expect(categoryOf({ kind: 'file', text: null, filePaths: ['/a', '/b'] }, yes)).toBe('folder')
  expect(categoryOf({ kind: 'file', text: null, filePaths: ['/a', '/b'] }, (p) => p === '/a')).toBe('file')
  expect(categoryOf({ kind: 'file', text: null, filePaths: [] }, yes)).toBe('file')
})
```

- [ ] **Step 2: Run `npm test -- tests/main/category.test.ts`。モジュールが無いため FAIL**

- [ ] **Step 3: `src/main/items/category.ts` と `src/shared/category.ts`・型を実装**

`looksLikeCommand` の規則:
- 空でない行が 1〜5 行で、各行は 300 文字以下
- ひらがな・カタカナ（`\p{Script=Hiragana}` / `\p{Script=Katakana}`）を含む行があれば false
- 空でない各行が、プロンプト（`$ `、`> `、`PS> `、`PS C:\…> `）で始まるか、先頭の語が既知コマンドで、その後が空白か行末であること。直前の行が `\` で終わる行（継続行）はこの条件を満たさなくてよい
- 既知コマンド: `git npm npx pnpm yarn node python python3 pip pip3 sudo cd ls ll cat cp mv rm mkdir touch chmod chown grep rg find kill pkill ps top htop docker docker-compose kubectl gh ssh scp curl wget make cargo go apt apt-get dnf yum brew systemctl journalctl echo export source tar unzip code vim nano less tail head sed awk which wsl ln du df rsync claude`

`isNotionUrl`: `new URL` のホストが `notion.so` / `notion.site` と一致するか、`.notion.so` / `.notion.site` で終わる。パースできなければ false。

`categoryOf`: `code` → `cli`。`text` → `looksLikeCommand` なら `cli`、それ以外は `text`。`url` → `isNotionUrl` なら `notion`、それ以外は `url`。`color` → `other`。`image` → `image`。`file` → パスが 1 つ以上あり、すべて `isDir` なら `folder`、それ以外は `file`。

- [ ] **Step 4: Run `npm test -- tests/main/category.test.ts`。PASS**

- [ ] **Step 5: `tests/main/repository.test.ts` にテストを追加**

```ts
test('upsert stores category and search filters by it', () => {
  const repo = mk()
  repo.upsert(txt('npm test'))
  repo.upsert(txt('議事録'))
  expect(repo.search({ ...hist(), category: 'cli' }).map((i) => i.title)).toEqual(['npm test'])
  expect(repo.search({ ...hist(), category: 'text' }).map((i) => i.category)).toEqual(['text'])
  expect(repo.search(hist())).toHaveLength(2)
})
test('category filter combines with search text', () => {
  const repo = mk()
  repo.upsert(txt('npm run build'))
  repo.upsert(txt('npm の説明文です'))
  expect(repo.search({ ...q('npm'), category: 'cli' })).toHaveLength(1)
})
test('folder vs file is decided once at save time via isDir', () => {
  const repo = new ItemRepository(openDb(':memory:'), () => 1, (p) => p.startsWith('/dir'))
  const a = repo.upsert(base({ kind: 'file', filePaths: ['/dir/a'], contentHash: 'f1' }))
  const b = repo.upsert(base({ kind: 'file', filePaths: ['/dir/a', '/x.txt'], contentHash: 'f2' }))
  expect(repo.get(a.id)!.category).toBe('folder')
  expect(repo.get(b.id)!.category).toBe('file')
})
test('countByCategory counts the tab, excludes deleted, includes zeros and all', () => {
  const repo = mk()
  repo.upsert(txt('npm test'))
  const d = repo.upsert(txt('議事録'))
  repo.upsert(txt('メモ'))
  repo.softDelete(d.id)
  const c = repo.countByCategory('history')
  expect(c).toMatchObject({ all: 2, cli: 1, text: 1, url: 0, notion: 0, file: 0, folder: 0, image: 0, other: 0 })
  expect(repo.countByCategory('snippets').all).toBe(0)
})
test('backfillCategories fills rows that predate the column, in batches', () => {
  const db = openDb(':memory:')
  const repo = new ItemRepository(db, () => 1)
  repo.upsert(txt('npm test'))
  repo.upsert(txt('議事録'))
  repo.upsert(base({ kind: 'url', title: 'n', text: 'https://www.notion.so/a', contentHash: 'u' }))
  db.sqlite.exec('UPDATE items SET category = NULL')
  expect(repo.backfillCategories(2)).toBe(2)
  expect(repo.backfillCategories(2)).toBe(1)
  expect(repo.backfillCategories(2)).toBe(0)
  expect(repo.search(hist()).map((i) => i.category).sort()).toEqual(['cli', 'notion', 'text'])
})
test('a NULL category reads back as a computed category, never null', () => {
  const db = openDb(':memory:')
  const repo = new ItemRepository(db, () => 1)
  const a = repo.upsert(txt('git status'))
  db.sqlite.exec('UPDATE items SET category = NULL')
  expect(repo.get(a.id)!.category).toBe('cli')
})
```

- [ ] **Step 6: Run `npm test -- tests/main/repository.test.ts`。新しいテストが FAIL**

- [ ] **Step 7: migration と repository を実装**

migration 2（`migrations` 配列の末尾に追加）: `ALTER TABLE items ADD COLUMN category TEXT; CREATE INDEX items_category ON items(category, is_snippet) WHERE deleted_at IS NULL;`。`Row` と `COLS` に `category` を追加し、`toItem` では NULL のとき `categoryOf(…, this.isDir)` で計算した値を返す（DB は書き換えない）。`countByCategory` は `GROUP BY category` の 1 クエリで、NULL の行は `toItem` と同じ計算で数えて合算する（付け直し前でも件数が合う）。

- [ ] **Step 8: Run `npm test` と `npm run typecheck`。すべて PASS（`Item` を作っている既存テストのフィクスチャに `category` を足す必要があればここで足す）**

- [ ] **Step 9: Commit**

```bash
git add src/shared src/main/items src/main/db tests/main
git commit -m "feat: 表示用の種別（8 つ）を保存時に判定し、絞り込みと件数を出す"
```

---

### Task 2: 設定の追加と IPC（件数・UI 設定・種別での検索）

**Files:**
- Modify: `src/shared/types.ts`, `src/main/settings.ts`, `src/main/ipc.ts`, `src/preload/index.ts`, `src/main/index.ts`, `tests/main/settings.test.ts`, `tests/main/ipc.test.ts`

**Interfaces:**
- Consumes: Task 1 の `countByCategory`、`backfillCategories`、`SearchQuery.category`
- Produces（`src/shared/types.ts`）:
  - `export interface WindowBounds { x: number; y: number; width: number; height: number }`
  - `Settings` に `windowBounds: WindowBounds | null`（既定 null）、`sidebarOpen: boolean`（既定 true）、`infoOpen: boolean`（既定 true）
  - `export type UiPatch = Partial<Pick<Settings, 'sidebarOpen' | 'infoOpen'>>`
  - `ClipperApi` に `countByCategory(tab: 'history' | 'snippets'): Promise<CategoryCounts>`、`updateUi(patch: UiPatch): Promise<void>` を追加
- Produces（`IpcDeps`）: `repo` に `countByCategory` を追加、`updateSettings: (patch: Partial<Settings>) => void` を追加
- IPC チャネル: `items:counts`（引数 tab）、`settings:updateUi`（引数 patch。`sidebarOpen` / `infoOpen` 以外のキーと boolean 以外の値は捨てる）
- `src/main/index.ts`: tray の `update` の中身を `updateSettings(patch)` という関数に出し、tray と IPC と（Task 3 の）ウィンドウで共用する。`createMainWindow` の直後に `setImmediate` で `backfillCategories()` を 0 が返るまで 1 バッチずつ回し（バッチ間も `setImmediate`）、1 件以上埋めたら最後に `notifyChanged()` を 1 回

- [ ] **Step 1: 失敗するテストを書く**

`tests/main/settings.test.ts`:
```ts
test('windowBounds: finite numbers with width/height >= 1, otherwise null', () => {
  // 書き込んだ JSON → loadSettings の結果
  // {x:10,y:20,width:800,height:500} → そのまま
  // {x:'a',...} / {x:1,y:2,width:0,height:5} / 配列 / 欠け → null
})
test('sidebarOpen / infoOpen default true; non-boolean falls back', () => { /* … */ })
```
`tests/main/ipc.test.ts`:
```ts
test('counts delegates to repo.countByCategory with the tab', () => { /* expect(h.counts('snippets')).toBe(fakeCounts) */ })
test('updateUi passes only sidebarOpen/infoOpen booleans to updateSettings', () => {
  h.updateUi({ sidebarOpen: false, infoOpen: 'x', theme: 'dark', windowBounds: { x: 0 } } as never)
  expect(updateSettings).toHaveBeenCalledWith({ sidebarOpen: false })
})
test('updateUi with nothing valid does not call updateSettings', () => { /* … */ })
```
（既存テストの書き方に合わせて具体的な期待値を書く）

- [ ] **Step 2: Run `npm test -- tests/main/settings.test.ts tests/main/ipc.test.ts`。FAIL**

- [ ] **Step 3: settings・ipc（`counts`、`updateUi` ハンドラ）・preload・index を実装**

- [ ] **Step 4: Run `npm test` と `npm run typecheck`。PASS**

- [ ] **Step 5: Commit**

```bash
git add src tests
git commit -m "feat: 種別の件数と UI 設定（サイドバー・INFO の開閉）の IPC、起動時の種別付け直し"
```

---

### Task 3: ウィンドウ（移動・サイズ変更・位置の復元・固定表示）

**Files:**
- Modify: `src/main/window.ts`, `src/main/ipc.ts`, `src/preload/index.ts`, `src/main/index.ts`, `src/shared/types.ts`, `tests/main/window.test.ts`, `tests/main/ipc.test.ts`

**Interfaces:**
- Consumes: Task 2 の `updateSettings`、`Settings.windowBounds`
- Produces（`src/main/window.ts`、純粋関数）:
  - `export const DEFAULT_SIZE = { width: 1000, height: 640 }`、`export const MIN_SIZE = { width: 640, height: 420 }`、`export const BAR_HEIGHT = 32`
  - `export function chooseBounds(saved: WindowBounds | null, workAreas: WindowBounds[], cursorArea: WindowBounds): WindowBounds`
  - `export function toggleAction(s: { visible: boolean; focused: boolean; pinned: boolean }): 'show' | 'hide' | 'focus'`
- Produces（`src/main/window.ts`、Electron 側）:
  - `createMainWindow(opts: { getTheme; getSavedBounds: () => WindowBounds | null; saveBounds: (b: WindowBounds) => void })`
  - `setPinned(on: boolean): void`、`isPinned(): boolean`（メモリのみ。起動時 false）
  - `resizeBy(dx: number, dy: number): void`（最小サイズで止める）
  - `suppressBlurHide<T>(fn: () => Promise<T>): Promise<T>`（`fn` の実行中は blur で閉じない）
  - `getWindow(): BrowserWindow | null`
- Produces（`ClipperApi`）: `setPinned(on: boolean): Promise<boolean>`（設定後の値を返す）、`isPinned(): Promise<boolean>`、`resizeBy(dx: number, dy: number): Promise<void>`
- IPC: `window:setPinned`、`window:isPinned`、`window:resizeBy`（数値以外・非有限は無視）

`chooseBounds` の規則:
- `saved` が null → `cursorArea` の中央に `DEFAULT_SIZE`
- `saved` の幅・高さを `MIN_SIZE` 以上に引き上げる
- バーの帯（`x, y, width, BAR_HEIGHT`）が、どれか 1 つの作業領域の中に縦方向は完全に収まり、横方向は 100px 以上重なる → その位置とサイズ（引き上げ後）を使う
- それ以外 → `cursorArea` の中央に `DEFAULT_SIZE`
- 中央に置くときは座標を `Math.round`

`toggleAction`: 見えていない → `show`。見えていて、固定表示中でフォーカスが無い → `focus`。それ以外 → `hide`。

- [ ] **Step 1: `tests/main/window.test.ts` に失敗するテストを書く**

```ts
const area = { x: 0, y: 0, width: 1920, height: 1080 }
const right = { x: 1920, y: 0, width: 1920, height: 1080 }
test('chooseBounds: nothing saved centers default size on the cursor display', () => {
  expect(chooseBounds(null, [area, right], right)).toEqual({ x: 2380, y: 220, width: 1000, height: 640 })
})
test('chooseBounds: keeps saved bounds whose bar is on a display', () => {
  const b = { x: 100, y: 50, width: 800, height: 500 }
  expect(chooseBounds(b, [area], area)).toEqual(b)
})
test('chooseBounds: saved on a removed monitor falls back to center', () => {
  expect(chooseBounds({ x: 2000, y: 100, width: 800, height: 500 }, [area], area)).toEqual({ x: 460, y: 220, width: 1000, height: 640 })
})
test('chooseBounds: bar above the top edge falls back; bar mostly off to the side falls back', () => {
  expect(chooseBounds({ x: 100, y: -10, width: 800, height: 500 }, [area], area).y).toBe(220)
  expect(chooseBounds({ x: 1850, y: 100, width: 800, height: 500 }, [area], area).x).toBe(460)
})
test('chooseBounds: too small saved size is raised to the minimum', () => {
  expect(chooseBounds({ x: 10, y: 10, width: 100, height: 100 }, [area], area)).toEqual({ x: 10, y: 10, width: 640, height: 420 })
})
test('toggleAction', () => {
  expect(toggleAction({ visible: false, focused: false, pinned: false })).toBe('show')
  expect(toggleAction({ visible: true, focused: true, pinned: false })).toBe('hide')
  expect(toggleAction({ visible: true, focused: false, pinned: false })).toBe('hide')
  expect(toggleAction({ visible: true, focused: false, pinned: true })).toBe('focus')
  expect(toggleAction({ visible: true, focused: true, pinned: true })).toBe('hide')
})
```
`tests/main/ipc.test.ts`: `window:resizeBy` 相当のハンドラが非有限値（`NaN`、文字列）を無視し、有限値だけ `resizeBy` に渡すこと。`setPinned` が boolean 以外を false として扱うこと。

- [ ] **Step 2: Run `npm test -- tests/main/window.test.ts tests/main/ipc.test.ts`。FAIL**

- [ ] **Step 3: `window.ts` を実装**

- `BrowserWindow` を `resizable: true`、`minWidth: 640`、`minHeight: 420` にする
- `showWindow` は `centerOnCursorDisplay` の代わりに `chooseBounds(getSavedBounds(), screen.getAllDisplays().map(d => d.workArea), カーソルの画面の workArea)` を `setBounds` する
- `move` / `resize` イベントを 500ms でまとめ、見えているときだけ `saveBounds(win.getBounds())`。`hide` の直前にも保存
- blur: `isPinned()` または `suppressBlurHide` 実行中なら閉じない（`guard.markBlurHide()` も呼ばない）
- `toggleWindow` / `toggleWindowFromTray` は `toggleAction` の結果で `showWindow` / `hideWindow` / `w.show(); w.focus()` を選ぶ（トレイ側の `guard.shouldIgnore()` は今まで通り「見えていない」ときだけ見る）
- `index.ts`: `getSavedBounds: () => settings.windowBounds`、`saveBounds: (b) => updateSettings({ windowBounds: b })`（`updateSettings` は tray の再描画などを、関係するキーが変わったときだけ行う。`windowBounds` だけの変更で tray を作り直さない）

- [ ] **Step 4: Run `npm test` と `npm run typecheck`。PASS**

- [ ] **Step 5: Commit**

```bash
git add src tests
git commit -m "feat: ウィンドウの移動・サイズ変更・位置の復元と固定表示"
```

---

### Task 4: バー・グリップ・カードの新デザイン

**Files:**
- Create: `src/renderer/components/TitleBar.tsx`, `src/renderer/components/ResizeGrip.tsx`, `tests/renderer/titleBar.test.tsx`
- Modify: `src/renderer/theme.css`, `src/renderer/index.css`（必要なら）, `src/renderer/components/Card.tsx`, `src/renderer/components/CardGrid.tsx`, `src/renderer/lib/kind.ts`, `src/renderer/App.tsx`, `tests/renderer/card.test.tsx`

**Interfaces:**
- Consumes: Task 1 の `Item.category`、`CATEGORY_LABELS`。Task 3 の `setPinned` / `isPinned` / `resizeBy`
- Produces:
  - `export function cardDetail(item: Item): string | null`（`src/renderer/lib/kind.ts`）: 画像 → `"424×168"`（幅・高さが無ければ null）、ファイル・フォルダ → `"3 件"`（1 件なら null）、CLI で `kind === 'code'` かつ `lang` あり → 言語名（今の `kindLabel` の言語名表）、テキスト・CLI（コマンド）→ `"120 文字"`、それ以外 → null
  - `Card` の props に `onDelete: () => void` を追加
  - `<TitleBar />`（props なし。マウント時に `isPinned()` で初期値を取る）、`<ResizeGrip />`（props なし）
  - CSS トークン `--cat-text --cat-cli --cat-url --cat-notion --cat-file --cat-folder --cat-image --cat-other`（両テーマ）と Tailwind 用 `--color-cat-*`

カードの構成（上から）: 色帯（種別名と `cardDetail`、右端に「表」の印）→ タイトル行（`image` のときは出さない）→ 今の中身 → 下部（左に削除ボタン、右に相対時刻）。色帯は `--cat-*` を背景にした薄い帯（例: `color-mix(in srgb, var(--cat-x) 22%, var(--card))`）と、文字色 `var(--cat-x)`。文字と帯の背景のコントラストが両テーマで 4.5:1 以上になる値を選ぶ。ファイルが見つからないときは帯の文字を「見つかりません」にする。`category === 'cli'` で `kind === 'text'`（コマンド）のカードとプレビューは、中身を等幅（今の `code` と同じ見た目、ハイライトなし）で表示する。削除ボタンは `aria-label="削除"`、`tabIndex={-1}`、クリックは `stopPropagation` してから `onDelete`（カードの選択もコピーも起きない）。

バー: 高さ 32px、`-webkit-app-region: drag`。左に小さく「konai-clipper」、右端に 📌 ボタン（`aria-label="固定表示"`、`aria-pressed`、`tabIndex={-1}`、`-webkit-app-region: no-drag`）。クリックで `setPinned(!pinned)` し、戻り値で表示を更新。今の header（タブと検索）はバーの下に置く。

グリップ: 右下 14×14px、`cursor: nwse-resize`、`no-drag`。pointerdown で pointer capture を取り、pointermove の `movementX/Y` を `requestAnimationFrame` でまとめて `resizeBy(dx, dy)` を送る。

- [ ] **Step 1: 失敗するテストを書く**

`tests/renderer/card.test.tsx`（今の「kind label in footer」系のテストを置き換える）:
```ts
test('card header shows the category label and detail', () => {
  // image 424×168 → header 「画像」「424×168」、タイトル行は無い
  // cli code lang=sql → 「CLI」「SQL」
  // text 'あいう' → 「テキスト」「3 文字」
  // url notion → 「Notion リンク」
})
test('delete button deletes without selecting the card', async () => {
  // onClick と onDelete を spy。削除ボタン（getByRole('button', {name: '削除'})）をクリック
  // → onDelete 1 回、onClick 0 回
})
test('missing file header says 見つかりません and the card is dimmed', () => { /* … */ })
test('table card still shows the 表 mark in the header', () => { /* … */ })
```
`tests/renderer/titleBar.test.tsx`:
```ts
test('pin button reflects isPinned and toggles via setPinned', async () => {
  // window.clipper.isPinned → false。クリック → setPinned(true) が呼ばれ、aria-pressed="true"
})
```

- [ ] **Step 2: Run `npm test -- tests/renderer/card.test.tsx tests/renderer/titleBar.test.tsx`。FAIL**

- [ ] **Step 3: 実装（トークン、`cardDetail`、Card、TitleBar、ResizeGrip、App への組み込み。App の `deleteItem` をカードの `onDelete` に渡す）**

- [ ] **Step 4: Run `npm test` と `npm run typecheck`。PASS（既存の keyboard / preview / contextMenu テストも通ること）**

- [ ] **Step 5: Commit**

```bash
git add src/renderer tests/renderer
git commit -m "feat: 移動できるバーと固定表示、サイズ変更グリップ、種別の色帯つきカード"
```

---

### Task 5: サイドバー（種別の絞り込み・件数・開閉）

**Files:**
- Create: `src/renderer/components/Sidebar.tsx`, `tests/renderer/sidebar.test.tsx`
- Delete: `src/renderer/components/Rail.tsx`
- Modify: `src/renderer/hooks/useItems.ts`, `src/renderer/hooks/useKeyboard.ts`, `src/renderer/App.tsx`, `tests/renderer/keyboard.test.tsx`

**Interfaces:**
- Consumes: Task 1 の `CATEGORIES`、`CATEGORY_LABELS`、`SearchQuery.category`。Task 2 の `countByCategory`、`updateUi`、`Settings.sidebarOpen`
- Produces:
  - `useItems(query: string, tab: Tab, category: Category | null): { items: Item[]; counts: CategoryCounts | null; reload: () => void }`（件数は `tab` と `version` が変わったときだけ取り直す。`query` では取り直さない）
  - `<Sidebar open counts selected onSelect onToggle />`（`selected: Category | null`、null = すべて）
  - `KeyboardActions` に `toggleSidebar: () => void`

振る舞い:
- 開いた状態: 幅 150px。見出し「種別」、「すべて」＋8 種別。各行にアイコン・表示名・件数。件数 0 の行は文字を `text-muted` にするが選べる。選択中は `bg-surface` と `aria-current="true"`
- 閉じた状態: 幅 40px。アイコンだけ（`title` と `aria-label` に表示名と件数）
- 開閉: サイドバー上部のボタンと `Ctrl+B`（検索欄にフォーカスがあっても効く。`preventDefault`）。開閉したら `updateUi({ sidebarOpen })`。初期値は `getSettings()` の `sidebarOpen`
- 種別を選ぶと選択位置を 0 に戻し、プレビューとメニューを閉じる（今の `query` / `tab` 変更時と同じ）。タブを切り替えても種別は保持
- 一覧が空で種別を選んでいるとき: 「この種別はありません」
- ボタンはすべて `tabIndex={-1}`（Tab キーはタブ切り替えのまま）

- [ ] **Step 1: 失敗するテストを書く（`tests/renderer/sidebar.test.tsx`、App 全体を描画し `window.clipper` をモック）**

```ts
test('shows all categories with counts, zero counts included', async () => { /* 「すべて 3」「CLI 1」「フォルダ 0」 */ })
test('clicking a category searches with it and resets selection', async () => {
  // CLI をクリック → search が { category: 'cli' } で呼ばれる。selectedIndex は 0
})
test('category filter is kept when switching tabs', async () => { /* Tab キー → search が tab: 'snippets', category: 'cli' */ })
test('Ctrl+B collapses and persists; works while the search box is focused', async () => {
  // 検索欄にフォーカス → Ctrl+B → updateUi({ sidebarOpen: false })、ラベル文字が消えアイコンだけ
})
test('deleting the last card of the selected category shows the empty message and updates counts', async () => {
  // 種別 CLI（1 件）を選択 → Delete → 「この種別はありません」、countByCategory が再度呼ばれる
})
```

- [ ] **Step 2: Run `npm test -- tests/renderer/sidebar.test.tsx`。FAIL**

- [ ] **Step 3: 実装（Sidebar、useItems、useKeyboard の `Ctrl+B`（`ctrlKey && key === 'b'`、Alt/Meta なし。メニューやプレビュー表示中も効いてよい）、App、Rail の削除）。削除・復元・`items:changed` の後に件数も取り直す**

- [ ] **Step 4: Run `npm test` と `npm run typecheck`。PASS**

- [ ] **Step 5: Commit**

```bash
git add src/renderer tests/renderer
git commit -m "feat: 種別のサイドバー（件数つきの絞り込み、Ctrl+B で開閉）"
```

---

### Task 6: プレビュー（拡大・回転・INFO・保存）

**Files:**
- Create: `src/renderer/lib/zoom.ts`, `tests/renderer/zoom.test.ts`
- Modify: `src/renderer/components/PreviewOverlay.tsx`, `src/renderer/App.tsx`, `src/main/ipc.ts`, `src/preload/index.ts`, `src/main/index.ts`, `src/shared/types.ts`, `tests/renderer/preview.test.tsx`, `tests/main/ipc.test.ts`

**Interfaces:**
- Consumes: Task 2 の `infoOpen` / `updateUi`。Task 3 の `suppressBlurHide`、`getWindow`
- Produces（`src/renderer/lib/zoom.ts`）:
  - `export interface View { scale: number | 'fit'; rotation: 0 | 90 | 180 | 270 }`
  - `export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4]`
  - `export function zoomIn(current: number): number`、`export function zoomOut(current: number): number`（`ZOOM_STEPS` の次・前の段。端で止まる。`current` が段の間ならその次・前の段）
  - `export function rotate(r: View['rotation']): View['rotation']`（+90、270 の次は 0）
- Produces（`ClipperApi`）: `saveImage(id: number): Promise<{ ok: boolean; canceled?: boolean }>`
- Produces（`IpcDeps`）: `saveImageAs: (srcPath: string, defaultName: string) => Promise<'saved' | 'canceled' | 'failed'>`（index.ts で `suppressBlurHide(() => dialog.showSaveDialog(getWindow(), …))` と `copyFile` を使って実装）。ハンドラ `saveImage(id)` は `repo.get(id)` が `kind === 'image'` で `imagePath` があるときだけ動く。既定名は `konai-clipper-YYYYMMDD-HHMMSS.png`（`createdAt` のローカル時刻）

振る舞い:
- 画像（`kind === 'image'` は `imagePath`、画像ファイル（`kind === 'file'` で `thumbPath` あり）は `thumbPath`）を表示するとき、下部のツールバーに − / + / 全体表示 / 回転。初期は `fit`（今の表示と同じ）。`fit` から + / − を押したら、そのときの実際の倍率から段を進める
- ホイール（`ctrlKey` 不要）で拡大縮小。倍率 1 超で画像をドラッグして移動（表示位置はカードを切り替えると戻る）
- キー（プレビュー表示中）: `+` / `=` 拡大、`-` 縮小、`0` 全体表示、`r` 回転、`i` INFO 開閉。PreviewOverlay 自身の keydown で処理する（`useKeyboard` はこれらのキーを無視している）
- 右上に INFO 開閉ボタンと ×（閉じる）。INFO 欄は幅 220px。項目: 種別、補足（`cardDetail` と同じ）、行数・文字数（テキスト系）、作成日時・最後に使った日時（`YYYY/MM/DD HH:mm`）、形式（画像）、パス（ファイル・フォルダ、全件）。開閉したら `updateUi({ infoOpen })`。初期値は `getSettings().infoOpen`
- 下部右に「保存」（`kind === 'image'` のときだけ）と「コピー」。保存が `failed` ならトースト「保存できませんでした」、`canceled` なら何もしない。保存してもウィンドウは閉じない
- `<` `>` ボタンを画面の左右に出す（端では押せない見た目）
- 追加するボタンはすべて `tabIndex={-1}`（既存テスト「the overlay has no focusable controls」を保つ）

- [ ] **Step 1: 失敗するテストを書く**

`tests/renderer/zoom.test.ts`:
```ts
test('zoomIn/zoomOut walk the steps and clamp', () => {
  expect(zoomIn(1)).toBe(1.5); expect(zoomOut(1)).toBe(0.75)
  expect(zoomIn(4)).toBe(4); expect(zoomOut(0.25)).toBe(0.25)
  expect(zoomIn(0.6)).toBe(0.75); expect(zoomOut(0.6)).toBe(0.5)
})
test('rotate cycles by 90', () => { expect(rotate(270)).toBe(0); expect(rotate(0)).toBe(90) })
```
`tests/renderer/preview.test.tsx`（追加）:
```ts
test('image preview: + zooms, r rotates, 0 fits; switching item resets the view', async () => { /* img の style の transform で確認 */ })
test('INFO pane toggles with i and the button, and persists via updateUi', async () => { /* … */ })
test('INFO shows created/last used time and file paths', async () => { /* … */ })
test('save button only for images; failed save shows a toast and keeps the window', async () => {
  // saveImage → { ok: false }。「保存できませんでした」、hideWindow は呼ばれない
})
test('image file preview shows the thumbnail with zoom tools but no save button', async () => { /* … */ })
```
`tests/main/ipc.test.ts`:
```ts
test('saveImage: non-image or missing item does nothing and returns ok:false', async () => { /* saveImageAs は呼ばれない */ })
test('saveImage: passes the image path and a timestamped default name', async () => {
  // createdAt = new Date(2026, 11, 20, 9, 5, 7).getTime() → 'konai-clipper-20261220-090507.png'
})
test('saveImage maps canceled / failed', async () => { /* canceled → {ok:false, canceled:true}, failed → {ok:false} */ })
```

- [ ] **Step 2: Run `npm test -- tests/renderer/zoom.test.ts tests/renderer/preview.test.tsx tests/main/ipc.test.ts`。FAIL**

- [ ] **Step 3: 実装**

- [ ] **Step 4: Run `npm test` と `npm run typecheck`。PASS**

- [ ] **Step 5: Commit**

```bash
git add src tests
git commit -m "feat: プレビューに拡大縮小・回転・INFO 欄・画像の保存を追加"
```

---

### Task 7: README・AppImage・手動確認

**Files:**
- Modify: `README.md`

- [ ] **Step 1: README を更新**: 「使い方」に、バーで移動 / 端と右下のグリップでサイズ変更 / 📌 固定表示 / 種別のサイドバーと `Ctrl+B` / プレビューのキー（`+` `-` `0` `r` `i`）と保存。キー一覧の表に `Ctrl+B` と、プレビュー中のキーを追加。ロードマップの 2 回目を完了にする

- [ ] **Step 2: Run `npm test` と `npm run typecheck`。PASS**

- [ ] **Step 3: Run `npm run dist:linux`。`dist/konai-clipper-0.1.0.AppImage` ができる**

- [ ] **Step 4: 使い捨て HOME（`/tmp/claude-1000/` 配下）と `--user-data-dir` で AppImage を `--ozone-platform=x11` で起動し、ウィンドウが開き、バー・サイドバー・色帯つきカードが表示されること、エラーが出ないことを確認して終了する（ユーザーの起動中のプロセスには触れない）**

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "docs: 見た目とウィンドウの使い方を README に追加"
```
