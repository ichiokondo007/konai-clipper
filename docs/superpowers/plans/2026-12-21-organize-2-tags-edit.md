# 整理機能 ②（タグ・編集）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 項目にタグを付け外しして色帯に表示し、サイドバーと検索の `#タグ` で絞り込めるようにする。プレビューの「編集」でタイトルと本文を直せるようにする。

**Architecture:** タグは `tags` と `item_tags` の 2 テーブル（migration 5）、編集のための「タイトルを自分で書き換えたか」は `items.title_custom` 列（migration 6）。タグ名の検証は共有の純粋関数。タグでの絞り込みは `SearchQuery.tag` と、検索文字の `#語` の両方をメインの `search` で SQL にする。編集はメインの `ItemRepository.edit` が本文から種類・ハッシュ・種別を付け直す（取り込み時と同じ `textItem` を使う）。画面は ① の `Dialog` 部品とサイドバーの区分欄の作りに合わせる。

**Tech Stack:** Electron 45, electron-vite, React 19, Tailwind 4（CSS 変数トークン）, better-sqlite3, Vitest（`npm test`、node / jsdom プロジェクト）

**Spec:** `docs/superpowers/specs/2026-12-20-organize-design.md`（「実装を 2 回に分ける」の ②: タグ・編集。① は main にマージ済み）

## Global Constraints

- タグ名: 前後の空白を除き、先頭の `#` は取り除いてから判定する。1〜30 文字（`[...s].length`）、空白（全角含む `\s`）と `#` を含まない。大文字小文字を区別しない（最初に作ったときの表記で表示）
- タグは履歴でもスニペットでも付けられる。タグを付けても自動削除の規則は変えない（`retention.ts` は触らない）
- どの項目（論理削除中の項目を含む）にも付いていないタグは自動で消す。論理削除の間はタグの対応を残す（「元に戻す」でタグも戻る）
- 検索欄の `#git` はタグ名の完全一致（大文字小文字を区別しない）で絞る。ほかの語と組み合わせられる（AND）。`#` の付かない語はタグ名に当たらない
- サイドバーのタグ欄: 今のタブでの件数つき、名前順、1 つだけ選択、もう一度クリックで解除。種別・区分・検索と AND。ウィンドウを開くたびに解除
- カードの色帯: 種別・補足のあとにタグのチップ（全タグ共通の灰色系）。最大 3 つ、残りは `+N`
- 編集: プレビューの「編集」ボタン・`Ctrl+E`・右クリック「編集」。テキスト系（`kind` が text / code / url / color）はタイトルと本文、画像・ファイルはタイトルだけ。「保存」（`Ctrl+Enter`）/「キャンセル」（`Esc`）。保存しても最後に使った日時は変えない
- 編集の規則: タイトルを空で保存すると本文の 1 行目（取り込み時と同じ `titleFor`）に戻り「自分で書き換えた」印を消す。タイトルを書き換えた項目は印を付ける。印の無い項目は本文を変えるとタイトルも新しい本文から作り直す。本文を変えたら `kind`・`lang`・`contentHash`・`category`・検索用テキストを付け直し、HTML・RTF は捨てる。新しい本文がほかの未削除の項目と同じ内容なら保存せず「同じ内容の項目がすでにあります」。本文が空・5,000,000 文字超は保存しない
- キー: `Ctrl+T` タグ…、`Ctrl+E` 編集（どちらもメニュー・ダイアログが開いていないとき。`Ctrl+E` はプレビュー中も効く）
- 既存の `kind`・`contentHash` の作り方（`textItem`）、自動削除の規則、① の機能（★・スニペット・区分・元に戻す）と、それ以前のキー操作・右クリックメニュー・表の変換・プレビュー・固定表示を壊さない
- 画面の文言は日本語。ダーク / ライト両テーマで読めること。ブラウザの `confirm` / `prompt` は使わない
- `npm test` と `npm run typecheck` が通ること。ユーザーのプロセスを名前で kill しない。手動確認の起動は `/tmp/claude-1000/` 配下の使い捨て HOME と `--user-data-dir` で行い、`~/.config` と `~/AppImages` に触れない

## Review Focus

1. タグを付けた項目を削除 →「元に戻す」→ タグも戻る。60 秒後に物理削除されたら、ほかに使われていないタグはサイドバーから消える（Task 2 のテスト）
2. 本文を編集して、ほかの項目と同じ内容になる → 保存されず、どちらの項目も消えない・変わらない（Task 6 のテスト）
3. 編集中のタイトル欄・本文欄で Space・矢印・`r`・`+`・`-`・`0`・`i`・Enter・Delete を押しても、プレビューやグリッドの操作が起きず文字として入る。IME 変換中の Enter で保存されない（Task 7 のテスト）
4. 検索欄に `#` だけ / `#存在しないタグ` / `#Git`（作成時は `git`）→ それぞれ「何もしない語として無視」「0 件」「git のタグに一致」（Task 3 のテスト）
5. 書式つき（HTML）でコピーした文章の本文を編集して保存 → コピーすると新しい本文がプレーンテキストで貼られる（古い HTML で貼られない）（Task 6 のテスト）

---

## File Structure

| ファイル | 役割 |
|---|---|
| `src/renderer/hooks/useOrganize.ts`（新規） | ① で App.tsx に入った整理の処理（登録・区分変更・外す・区分ダイアログ・ドロップ・`folderLabel`）を移す |
| `src/shared/types.ts`（変更） | `Tag`、`TagCount`、`TagResult`、`EditPatch`、`EditResult`、`Item.tags`、`Item.titleCustom`、`SearchQuery.tag`、`ClipperApi` の追加 |
| `src/shared/tag.ts`（新規） | `MAX_TAG_NAME`、`normalizeTagName` |
| `src/main/db/migrations.ts`（変更） | migration 5: `tags`・`item_tags`。migration 6: `items.title_custom` |
| `src/main/items/tags.ts`（新規） | `TagRepository`: 付け外し・一覧と件数・名前変更・削除・使われていないタグの掃除 |
| `src/main/items/repository.ts`（変更） | 検索結果にタグを載せる、`tag` と `#語` での絞り込み、`edit` |
| `src/main/ipc.ts`・`src/preload/index.ts`・`src/main/index.ts`（変更） | 新しい API。物理削除のあとにタグの掃除 |
| `src/renderer/components/Card.tsx`（変更） | 色帯のタグチップ |
| `src/renderer/components/TagEditor.tsx`（新規） | タグの付け外しダイアログ（候補つき） |
| `src/renderer/components/TagSection.tsx`（新規） | サイドバーの「タグ」欄 |
| `src/renderer/components/PreviewOverlay.tsx`（変更） | INFO のタグ行、「編集」ボタンと編集モード |
| `src/renderer/components/ContextMenu.tsx`（変更） | 「タグ…」「編集」 |
| `src/renderer/hooks/useKeyboard.ts`・`useItems.ts`・`App.tsx`（変更） | `Ctrl+T`・`Ctrl+E`、タグの絞り込み状態 |
| `README.md`（変更） | 使い方・キー表・ロードマップ |

---

### Task 1: 整理の処理を `useOrganize` へ移す（振る舞いは変えない）

**Files:**
- Create: `src/renderer/hooks/useOrganize.ts`
- Modify: `src/renderer/App.tsx`
- Test: 既存の `tests/renderer/*.test.tsx`（新しいテストは不要。全部が変更なしで通ること）

**Interfaces:**
- Produces: `useOrganize(deps)` が ① の整理の状態と処理（`registerSnippet`・`moveSnippet`・`unsnippet`・`openPicker`・`pickFolder`・`createFolderInPicker`・`dropItem`・`folderLabel`・区分のダイアログの状態と描画に必要な値）を返す。`deps` は `App` から渡す `items`・`tab`・`folders`・`showNotice`・元に戻すトーストの設定関数・`afterOrganize` など、今 App の中で参照している値。名前と形は実装者が決めてよいが、App.tsx から整理の処理本体が無くなること

- [ ] **Step 1: 既存テストが通ることを確認** — Run: `npm test` / Expected: 422 件 PASS
- [ ] **Step 2: 移す**（ロジックは 1 行も変えない。`useCallback` の依存も今のまま）
- [ ] **Step 3: 確認** — Run: `npm test && npm run typecheck` / Expected: 同じ件数が PASS、型エラーなし。App.tsx が 450 行以下
- [ ] **Step 4: Commit** — `git commit -m "refactor: 整理の処理を useOrganize に移す"`

---

### Task 2: タグのテーブルとリポジトリ

**Files:**
- Modify: `src/shared/types.ts`、`src/main/db/migrations.ts`
- Create: `src/shared/tag.ts`、`src/main/items/tags.ts`
- Test: `tests/shared/tag.test.ts`、`tests/main/tags.test.ts`

**Interfaces:**
- Produces（`src/shared/types.ts`）:
  ```ts
  export interface Tag { id: number; name: string }
  export interface TagCount extends Tag { count: number }        // 今のタブの未削除の項目数
  export type TagError = 'invalid' | 'duplicate' | 'missing'
  export type TagResult = { ok: true; tag: Tag } | { ok: false; reason: TagError }
  // Item に追加: tags: Tag[]   （名前順。読み出し時に付ける）
  // SearchQuery に追加: tag?: string   （タグ名。大文字小文字を区別しない完全一致）
  ```
- Produces（`src/shared/tag.ts`）: `MAX_TAG_NAME = 30`、`normalizeTagName(raw: string): string | null`
- Produces（migration 5、配列の末尾に追加）:
  ```sql
  CREATE TABLE tags (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL COLLATE NOCASE UNIQUE, created_at INTEGER NOT NULL);
  CREATE TABLE item_tags (
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (item_id, tag_id)
  );
  CREATE INDEX item_tags_tag ON item_tags(tag_id);
  ```
- Produces `class TagRepository { constructor(db: Db, now?: () => number) }`:
  - `add(itemId: number, name: string): TagResult` — 名前が不正 → `invalid`、項目が無い（論理削除中を含む）→ `missing`。同名のタグがあればそれを付ける（表記は最初のまま）。すでに付いていれば何もせず `ok`
  - `remove(itemId: number, tagId: number): void` — 外したあと、どの項目にも付いていないタグなら消す
  - `list(tab: 'history' | 'snippets'): TagCount[]` — 今のタブの未削除の項目に付いているタグを名前順（`localeCompare(b, 'ja')`）。件数 0 のタグ（論理削除中の項目にだけ付いているもの）は出さない
  - `tagsOf(itemIds: number[]): Map<number, Tag[]>` — 名前順
  - `rename(tagId: number, name: string): TagResult` — 自分と大文字小文字だけ違う名前は成功。ほかのタグと同名 → `duplicate`
  - `delete(tagId: number): void` — すべての項目から外して消す
  - `pruneOrphans(): number` — どの行にも付いていないタグを消し、消した数を返す

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('normalizeTagName', () => {
  expect(normalizeTagName('  #git ')).toBe('git')
  expect(normalizeTagName('仕事')).toBe('仕事')
  expect(normalizeTagName('a b')).toBeNull()
  expect(normalizeTagName('a　b')).toBeNull()   // 全角空白
  expect(normalizeTagName('a#b')).toBeNull()
  expect(normalizeTagName('#')).toBeNull()
  expect(normalizeTagName('あ'.repeat(30))).toBe('あ'.repeat(30))
  expect(normalizeTagName('あ'.repeat(31))).toBeNull()
})
test('add reuses a tag case-insensitively and keeps the first spelling', () => {
  // a に 'Git' → b に 'git' → tagsOf([a,b]) はどちらも { name: 'Git' } で同じ id
})
test('remove drops a tag that no item uses any more', () => {})
test('list counts live items in the tab only', () => {
  // 履歴 2 件と スニペット 1 件に 'git'、論理削除の 1 件に 'old' → list('history') は [{ name:'git', count:2 }]
})
test('soft-deleted items keep their tags; purge then pruneOrphans removes unused tags', () => {
  // 'old' だけ付いた項目を softDelete → restore → tagsOf で 'old' が残る
  // 再び softDelete → 61 秒後に purgeDeleted → pruneOrphans() === 1 → list に 'old' が無い
})
test('rename and delete', () => { /* 'Git'→'GIT' ok、ほかのタグと同名は duplicate、delete で項目から外れる */ })
test('add to a missing item is missing; bad name is invalid', () => {})
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/shared/tag.test.ts tests/main/tags.test.ts` / Expected: FAIL
- [ ] **Step 3: 型・migration 5・`normalizeTagName`・`TagRepository` を実装する**（`Item.tags` を足したことで型エラーになる所は空配列で通す。Task 3 で読むようにする）
- [ ] **Step 4: 通過を確認** — Run: `npm test && npm run typecheck` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: タグのテーブルとリポジトリ"`

---

### Task 3: 検索にタグを載せる・タグで絞る・タグの IPC

**Files:**
- Modify: `src/main/items/repository.ts`、`src/main/ipc.ts`、`src/preload/index.ts`、`src/main/index.ts`、`src/shared/types.ts`
- Test: `tests/main/repository.test.ts`、`tests/main/ipc.test.ts`

**Interfaces:**
- Consumes: Task 2 の `TagRepository`、`Tag`、`TagCount`、`TagResult`
- Produces:
  - `ItemRepository.search` の結果の各項目に `tags`（`tagsOf` で一度に取る）。`get` も同じ
  - `q.tag` があればそのタグ名（`COLLATE NOCASE` の完全一致）の項目だけ。検索文字の語のうち `#` で始まる語は、`#` を除いた残りを `normalizeTagName` に通し、通ったものをタグの条件として AND で足す（通らない語、`#` だけの語は無視）。`#` で始まる語は本文の検索語にはしない
  - `ClipperApi` に追加（変更系は成功後に `notifyChanged()`）:
    ```ts
    addTag(itemId: number, name: string): Promise<TagResult>   // 'tags:add'
    removeTag(itemId: number, tagId: number): Promise<void>     // 'tags:remove'
    listTags(tab: 'history' | 'snippets'): Promise<TagCount[]>  // 'tags:list'
    renameTag(tagId: number, name: string): Promise<TagResult>  // 'tags:rename'
    deleteTag(tagId: number): Promise<void>                     // 'tags:delete'
    ```
    画面から来た値の検証は ① と同じ（id は正の整数、名前は文字列でなければ `invalid` / 何もしない）。`search` の `tag` は文字列以外なら無視
  - `src/main/index.ts`: 物理削除（`purgeDeleted` と `prune`）を行うたびに、そのあと `tags.pruneOrphans()` を呼ぶ。消えたタグがあれば `notifyChanged()`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('search returns tags on each item, by name', () => {})
test('tag filter and #word search', () => {
  // a: 'git'（作成時の表記）、b: 'work'
  expect(ids({ text: '#Git' })).toEqual([a])
  expect(ids({ text: '#none' })).toEqual([])
  expect(ids({ text: '#' })).toEqual(allIds)          // '#' だけは無視
  expect(ids({ text: '#git hello' })).toEqual(/* a のうち本文に hello を含むもの */)
  expect(ids({ text: '', tag: 'WORK' })).toEqual([b])
})
test('a #word is not used as a body search term', () => { /* 本文に '#git' と書かれただけの項目は '#git' で当たらない */ })
test('tag handlers validate input and notify', () => {})
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/main/repository.test.ts tests/main/ipc.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通過を確認** — Run: `npm test && npm run typecheck` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: 検索のタグ表示と #タグ での絞り込み、タグの IPC"`

---

### Task 4: カードのタグチップとタグの付け外し画面

**Files:**
- Create: `src/renderer/components/TagEditor.tsx`
- Modify: `src/renderer/components/Card.tsx`、`src/renderer/components/ContextMenu.tsx`、`src/renderer/components/PreviewOverlay.tsx`、`src/renderer/hooks/useKeyboard.ts`、`src/renderer/App.tsx`（または `useOrganize.ts`）
- Test: `tests/renderer/card.test.tsx`、`tests/renderer/tagEditor.test.tsx`（新規）、`tests/renderer/organize.test.tsx`、`tests/renderer/contextMenu.test.tsx`、`tests/renderer/preview.test.tsx`

**Interfaces:**
- Consumes: Task 3 の `addTag`・`removeTag`・`listTags`、`Item.tags`、① の `Dialog`
- Produces:
  - `Card`: 色帯の補足のあと（「表」の印より前）にタグのチップ。最大 3 つ、残りは `+N`。チップは `#名前` 表示、灰色系（`bg-surface` / `text-muted` 相当のトークン）、はみ出しは省略
  - `TagEditor({ item, allTags: TagCount[], onAdd(name): Promise<TagResult>, onRemove(tagId), onClose })` — `Dialog`（`aria-label="タグ"`）の中に、付いているタグのチップ（× で外す、`aria-label="タグ「{name}」を外す"`）と入力欄。入力に合う既存のタグを候補に最大 8 件（前方一致、付いているものは除く）。上下で候補を選び Enter で追加、候補を選んでいなければ入力した名前で追加。IME 変換中の Enter は無視。結果が `invalid` なら「1〜30 文字で、空白と # は使えません」、`missing` なら「項目が見つかりません」を表示して閉じない。追加後は入力欄を空に。`Esc` で閉じる
  - 開き方: 右クリック「タグ…」（ヒント `Ctrl+T`、両方のタブ、「削除」の上）、`Ctrl+T`（選択中の項目）、プレビューの INFO 欄の「タグ」行（チップと「＋」ボタン。「＋」で `TagEditor`）
  - `KeyboardActions` に `tagSelected: () => void`。`Ctrl+T` はメニュー・プレビュー・ダイアログが開いていないとき、検索欄でもグリッドでも効く（`Ctrl+P` / `Ctrl+S` と同じ扱い）

- [ ] **Step 1: 失敗するテストを書く**

```ts
// card.test.tsx
test('band shows up to 3 tag chips and +N', () => {
  renderCard({ tags: [{id:1,name:'a'},{id:2,name:'b'},{id:3,name:'c'},{id:4,name:'d'},{id:5,name:'e'}] })
  expect(screen.getByText('#a')).toBeTruthy()
  expect(screen.queryByText('#d')).toBeNull()
  expect(screen.getByText('+2')).toBeTruthy()
})
// tagEditor.test.tsx
test('typing shows matching existing tags; Enter adds the highlighted one', async () => {})
test('Enter without a highlighted suggestion adds the typed name; invalid shows the message and stays open', async () => {
  expect(await screen.findByText('1〜30 文字で、空白と # は使えません')).toBeTruthy()
})
test('× removes a tag; Enter during IME composition does nothing', () => {})
// organize.test.tsx
test('Ctrl+T opens the tag editor for the selected item; grid keys are blocked while open', async () => {})
// preview.test.tsx
test('INFO shows tags and ＋ opens the tag editor', () => {})
```

- [ ] **Step 2: 失敗を確認** — Run: `npm test` / Expected: 新しいテストが FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通過を確認** — Run: `npm test && npm run typecheck` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: カードのタグ表示とタグの付け外し"`

---

### Task 5: サイドバーの「タグ」欄とタグでの絞り込み

**Files:**
- Create: `src/renderer/components/TagSection.tsx`
- Modify: `src/renderer/components/Sidebar.tsx`、`src/renderer/hooks/useItems.ts`、`src/renderer/App.tsx`
- Test: `tests/renderer/sidebar.test.tsx`、`tests/renderer/organize.test.tsx`

**Interfaces:**
- Consumes: Task 3 の `listTags`・`renameTag`・`deleteTag`、① の `NameDialog`・`ConfirmDialog`
- Produces:
  - `TagSection({ tags: TagCount[], selected: string | null, onSelect(name | null), onRename(tag), onDelete(tag) })` — 区分欄の下。見出し「タグ」、行は `#名前` と件数。タグが 1 つも無いときは「タグはまだありません」（灰色）。選択中は強調、もう一度クリックで解除。右クリックで小さなメニュー「名前を変更」/「削除」
  - 名前の変更は `NameDialog`（タイトル「タグの名前を変更」、エラー文は `invalid`「1〜30 文字で、空白と # は使えません」、`duplicate`「同じ名前のタグがあります」、`missing`「タグが見つかりません」、IPC 自体の失敗は「保存できませんでした」）。削除は `ConfirmDialog`:「タグ『#{name}』を {n} 件の項目から外して削除します」（`n` はそのタブでの件数）
  - `useItems(query, tab, category, folder, tag: string | null)` で `tag` を検索に渡し、タグ一覧（`listTags(tab)`）も一緒に読み直す（一覧の更新・タブ切り替え・`onItemsChanged` のとき）
  - `App`: `tag` の状態。開いたとき（`onShown`）に解除。選んでいるタグが一覧から消えたら解除。サイドバーを閉じた（レール）ときはタグ欄を出さない
  - 空表示の文言に「このタグの項目はありません」（タグを選んでいて空のとき）

- [ ] **Step 1: 失敗するテストを書く**

```ts
// sidebar.test.tsx
test('tag section lists #name with counts, and an empty message when there are none', () => {})
// organize.test.tsx
test('clicking a tag filters (AND with category); clicking again clears; show clears it', async () => {
  expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ tag: 'git', category: 'cli' }))
})
test('deleting a tag asks with its count, then calls deleteTag', async () => {
  expect(screen.getByText('タグ『#git』を 7 件の項目から外して削除します')).toBeTruthy()
})
test('rename duplicate shows 同じ名前のタグがあります and stays open', async () => {})
```

- [ ] **Step 2: 失敗を確認** — Run: `npm test` / Expected: 新しいテストが FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通過を確認** — Run: `npm test && npm run typecheck` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: サイドバーのタグ欄とタグでの絞り込み"`

---

### Task 6: 編集（リポジトリと IPC）

**Files:**
- Modify: `src/main/db/migrations.ts`、`src/main/items/repository.ts`、`src/main/ipc.ts`、`src/preload/index.ts`、`src/shared/types.ts`
- Test: `tests/main/repository.test.ts`、`tests/main/ipc.test.ts`

**Interfaces:**
- Consumes: `textItem`（`src/main/clipboard/snapshot.ts`）、`titleFor`（`src/main/clipboard/classify.ts`）、`categoryOf`（`src/main/items/category.ts`）、`MAX_COPY_TEXT`（`src/main/ipc.ts`。共有したいなら `src/shared` へ移してよい）
- Produces:
  - migration 6: `ALTER TABLE items ADD COLUMN title_custom INTEGER NOT NULL DEFAULT 0;`
  - `Item.titleCustom: boolean`
  - `export interface EditPatch { title?: string; text?: string }`（`text` はテキスト系のみ）
  - `export type EditResult = { ok: true } | { ok: false; reason: 'invalid' | 'duplicate' | 'missing' }`
  - `ItemRepository.edit(id: number, patch: EditPatch): EditResult` — 1 トランザクション:
    - 対象は未削除の行。無ければ `missing`
    - `text` が指定されたとき: テキスト系でなければ `invalid`。前後の空白だけ / 空 / `MAX_COPY_TEXT` 超は `invalid`。`textItem(text)` で `kind`・`lang`・`contentHash` を得る。ハッシュが自分以外の未削除の行と同じなら `duplicate`。`html`・`rtf` を NULL、`category` を `categoryOf` で付け直す
    - タイトル: `patch.title` が指定され、前後の空白を除いて空でなければその値（80 文字までは今の `TITLE_MAX` に合わせて切る）にして `title_custom = 1`。空なら `title_custom = 0` に戻す。`title_custom = 0` の行は、新しい（または今の）本文から `titleFor` で作り直す
    - `search_text` を取り込み時と同じ組み立て（タイトル・本文・ファイル名）で更新する（FTS はトリガーで追従）
    - `last_used_at`・`is_pinned`・`is_snippet`・`folder_id`・タグは変えない
  - `ClipperApi.editItem(id: number, patch: EditPatch): Promise<EditResult>`（`'items:edit'`）。値の検証: id は正の整数、`title` / `text` は文字列か未指定、それ以外 → `{ ok: false, reason: 'invalid' }`。成功後に `notifyChanged()`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('editing the body re-derives kind, hash, category, title and drops html/rtf', () => {
  // html 付きの 'hello' → edit(id, { text: 'https://example.com' })
  expect(repo.get(id)).toMatchObject({ kind: 'url', category: 'url', title: 'https://example.com', html: null, rtf: null, titleCustom: false })
  expect(repo.search(q('example'))[0].id).toBe(id)
})
test('a custom title survives body edits; an empty title goes back to the first line', () => {})
test('editing to the same content as another live item is refused and changes nothing', () => {
  expect(repo.edit(a, { text: 'B の本文' })).toEqual({ ok: false, reason: 'duplicate' })
  expect(repo.get(a)!.text).toBe('A の本文')
})
test('editing keeps lastUsedAt, pin, snippet, folder and tags', () => {})
test('image and file items accept only a title; empty body is invalid; missing id is missing', () => {})
test('editItem handler validates and notifies', () => {})
```

- [ ] **Step 2: 失敗を確認** — Run: `npx vitest run tests/main/repository.test.ts tests/main/ipc.test.ts` / Expected: FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通過を確認** — Run: `npm test && npm run typecheck` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: 項目の編集（タイトル・本文）"`

---

### Task 7: プレビューの編集モード

**Files:**
- Modify: `src/renderer/components/PreviewOverlay.tsx`、`src/renderer/components/ContextMenu.tsx`、`src/renderer/hooks/useKeyboard.ts`、`src/renderer/App.tsx`
- Test: `tests/renderer/preview.test.tsx`、`tests/renderer/contextMenu.test.tsx`、`tests/renderer/organize.test.tsx`

**Interfaces:**
- Consumes: Task 6 の `editItem`、`EditResult`
- Produces:
  - プレビュー下部（「コピー」の左）に「編集」ボタン。押すか `Ctrl+E` で編集モード: タイトルの入力欄（全種類）と本文のテキストエリア（テキスト系のみ、等幅、プレビューの本文の場所に置く）。最初のフォーカスは本文（無ければタイトル）
  - 編集モードのボタン:「保存」（`Ctrl+Enter`）/「キャンセル」（`Esc`）。`Esc` は編集モードだけを抜け、プレビューは閉じない
  - 編集モードの間は、プレビューのキー（Space・矢印・h/l・`r`・`+`・`-`・`=`・`0`・`i`・Enter・`Ctrl+E`）とグリッドのキーを一切処理しない（入力欄に任せる）。前後の項目への移動ボタンも無効
  - 保存の結果: `ok` → 編集モードを抜ける。`duplicate` →「同じ内容の項目がすでにあります」、`invalid` →「本文が空か、大きすぎます」、`missing` →「項目が見つかりません」、IPC の失敗 →「保存できませんでした」を編集欄の下に出し、編集モードのまま
  - 右クリック「編集」（ヒント `Ctrl+E`、両方のタブ、「タグ…」の上）と、グリッドでの `Ctrl+E`: その項目のプレビューを開いて編集モードにする
  - 編集の保存で一覧の並びは変わらない（最後に使った日時を変えないため）。プレビューは同じ項目を表示し続ける（id で追いかける今の仕組みのまま）

- [ ] **Step 1: 失敗するテストを書く**

```ts
// preview.test.tsx
test('編集 → type → Ctrl+Enter saves with editItem(id, { title, text })', async () => {})
test('while editing, Space / arrows / r / + / i / Enter type into the field and do nothing else', async () => {
  // r を押しても回転しない、ArrowRight で次の項目へ移らない、Enter でコピーされない（api.copyItem が呼ばれない）
})
test('Esc leaves edit mode but keeps the preview open', () => {})
test('duplicate result shows the message and stays in edit mode', async () => {
  api.editItem.mockResolvedValue({ ok: false, reason: 'duplicate' })
  expect(await screen.findByText('同じ内容の項目がすでにあります')).toBeTruthy()
})
test('image items show only the title field', () => {})
test('Enter during IME composition in the title field does not save', () => {})
// organize.test.tsx
test('Ctrl+E on the grid opens the preview in edit mode', async () => {})
```

- [ ] **Step 2: 失敗を確認** — Run: `npm test` / Expected: 新しいテストが FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通過を確認** — Run: `npm test && npm run typecheck` / Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: プレビューでタイトルと本文を編集"`

---

### Task 8: README と手動確認

**Files:**
- Modify: `README.md`

- [ ] **Step 1: README を更新する** — 「整理」の節にタグ（付け方 3 通り・`#タグ` 検索・サイドバー・名前変更と削除・自動で消える）と編集（開き方・テキスト系と画像ファイルの違い・保存とキャンセル・書式が消えること・同じ内容は保存できないこと）を追加。キー表に `Ctrl+T` / `Ctrl+E` / 編集中の `Ctrl+Enter`・`Esc`。ロードマップで 3 回目を実装済みに
- [ ] **Step 2: 全体の確認** — Run: `npm test && npm run typecheck` / Expected: PASS
- [ ] **Step 3: Commit** — `git commit -m "docs: タグと編集の使い方を README に追加"`
- 起動しての確認（ビルド・使い捨て環境・スクリーンショット）は controller が行う
