# 右クリックメニューと表の変換 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** カードの右クリック（または Shift+F10 / メニューキー）でメニューを出し、表として読めるカードを Markdown 表・CSV・TSV に変換してクリップボードへ入れ、履歴にも残す。

**Architecture:** 表の読み取りと書き出しは DOM に依存しない純粋関数（`src/shared/table.ts`）にし、HTML の表だけは画面側で `DOMParser` を使って行データにする（`src/renderer/lib/htmlTable.ts`）。変換は画面側で行い、結果の文字列を新しい IPC `items:copyText` でメインへ渡す。メインはそれを通常のテキスト項目として保存・クリップボードへ書き込み・ウィンドウを閉じる（既存の `copy` と同じ流れ）。

**Tech Stack:** 既存のまま（Electron 45 / React 19 / Tailwind 4 / better-sqlite3 / Vitest）。新しい依存は追加しない。

**Spec:** `docs/superpowers/specs/2026-12-20-table-convert-design.md`

## Global Constraints

- 新しい npm 依存は追加しない（CSV・HTML の読み取りも自前）
- 入力の判定順: HTML の表 → Markdown 表 → TSV → CSV。表は「2 行以上かつ 2 列以上」
- 表の前後の文章は無視し、最初に見つかった表を対象にする
- Markdown 出力: 1 行目を見出し行。列幅を揃える（全角は幅 2）。セル内 `|` は `\|`、改行は `<br>`
- CSV 出力: RFC 4180。カンマ・`"`・改行を含むセルはクォート。改行は CRLF
- TSV 出力: セル内のタブと改行は空白 1 つに置き換える
- 列数が足りない行は空セルで補う
- 元と同じ形式は選べない（灰色）。表が見つからなければ「表に変換」全体が灰色
- 変換後: クリップボードへ書き、新しいテキストのカードとして履歴の先頭へ（同じ内容なら先頭へ移すだけ）、ウィンドウを閉じる
- 失敗時: ウィンドウは閉じず、トースト「表として読み取れませんでした」
- メニュー項目の文言: `プレビュー` `コピー` `表に変換` ▸ `Markdown 表` `CSV` `TSV`、`削除`。ショートカット表示 `Space` `Enter` `Delete`
- メニューはアプリ内で描き、`theme.css` の色トークン（`bg` `surface` `card` `border` `text` `muted` `accent`）だけを使う
- 表として読めるテキストのカードの右上に、控えめな文字「表」（バッジ色・絵文字なし）

## Review Focus

- **LLM の回答（説明文 → 表 → 説明文、表が 2 つ）**: 最初の表だけを、前後の文を含めずに変換する → Task 2 `parseTable picks the first table inside prose`
- **全角文字を含むセル（「東京都」「Ｔｏｋｙｏ」）**: Markdown 出力の `|` の位置が等幅フォントで揃う → Task 2 `markdown pads by display width`
- **CSV のクォート内のカンマ・改行・`""`、列数の揃わない行**: セルが分割されず、足りない列は空で補う → Task 2 `csv quoted fields` / `ragged rows are padded`
- **表に見えない文（`Hello, world` 1 行、`a,b` 1 行、文章中のカンマ）**: 表と判定しない → Task 2 `prose with commas is not a table`
- **Excel / Google スプレッドシートからのコピー（HTML の `<style>` 付き表 + TSV のプレーンテキスト）**: HTML の表が優先され、`<th>`・`colspan` があっても列がずれない → Task 3 `excel-like html with style and colspan`

---

## File Structure

```
src/shared/table.ts                       表の読み取り（Markdown / TSV / CSV）と書き出し（Markdown / CSV / TSV）。DOM 非依存
src/renderer/lib/htmlTable.ts             HTML 文字列 → string[][]（DOMParser）
src/renderer/lib/tableOf.ts               Item → 表（HTML 優先、無ければ text）。印の表示とメニューで共用
src/renderer/components/ContextMenu.tsx   右クリックメニュー（サブメニュー付き）
src/renderer/components/Card.tsx          「表」の印を追加（修正）
src/renderer/components/CardGrid.tsx      右クリックを App へ伝える（修正）
src/renderer/App.tsx                      メニューの開閉・変換・トースト（修正）
src/renderer/hooks/useKeyboard.ts         Shift+F10 / ContextMenu キー、メニュー表示中のキー振り分け（修正）
src/main/clipboard/snapshot.ts            textItem(text) を切り出し（修正）
src/main/ipc.ts                           copyText ハンドラ（修正）
src/preload/index.ts, src/shared/types.ts ClipperApi.copyText（修正）
tests/shared/table.test.ts, tests/renderer/htmlTable.test.ts, tests/renderer/contextMenu.test.tsx, tests/main/ipc.test.ts（追記）
```

`tests/shared/**` は node 環境で動かす（vitest の project 設定に追加が必要なら Task 2 で行う）。

---

### Task 1: 不安定なテスト「toast disappears after 5 seconds」を直す

**Files:**
- Modify: `tests/renderer/keyboard.test.tsx`（必要なら `src/renderer/components/Toast.tsx`）

負荷が高いと失敗する（全体実行で数回に 1 回）。`vi.useFakeTimers({ shouldAdvanceTime: true })` で実時間も進むため、削除の Promise 解決とトーストのタイマー開始の順序が揺れるのが原因と思われる。原因を確かめてから直す。

- [ ] **Step 1: 再現する** — `for i in $(seq 1 20); do npm test -- tests/renderer/keyboard.test.tsx 2>&1 | grep -E "Tests "; done` を CPU 負荷をかけた状態（例: 別シェルで `yes > /dev/null` を数本）で実行し、失敗を確認する。原因（何が残っている／消えていないか）をレポートに書く
- [ ] **Step 2: 直す** — テストは「トーストが表示されたあとでタイマーを進める」順序を保証する形にする（例: `shouldAdvanceTime` を使わず、`findByText` の後に `act(() => vi.advanceTimersByTime(TOAST_MS + 100))`、最後に `vi.useRealTimers()`）。製品コードに原因があればそちらを直す
- [ ] **Step 3: 確認** — Step 1 と同じ負荷付きの 20 回実行で全て成功。全体 `npm test` も成功
- [ ] **Step 4: Commit** — `git commit -m "test: トーストの自動消去テストを負荷に強くする"`

---

### Task 2: 表の読み取りと書き出し（`src/shared/table.ts`）

**Files:**
- Create: `src/shared/table.ts`
- Test: `tests/shared/table.test.ts`

**Interfaces:**
- Produces:
  - `export type TableFormat = 'markdown' | 'csv' | 'tsv' | 'html'`
  - `export type OutputFormat = 'markdown' | 'csv' | 'tsv'`
  - `export interface ParsedTable { format: TableFormat; rows: string[][] }` — `rows` は全行同じ列数（足りない行は `''` で補った後）
  - `export function parseTextTable(text: string): ParsedTable | null` — Markdown → TSV → CSV の順に試す。HTML は扱わない
  - `export function formatTable(rows: string[][], to: OutputFormat): string`
  - `export function displayWidth(s: string): number` — East Asian Wide / Fullwidth を 2、それ以外を 1

アルゴリズム（テストで決まらない部分）:
- **Markdown**: 行頭・行末の `|` は任意。2 行目が区切り行（各セルが `/^\s*:?-{3,}:?\s*$/`）の連続ブロックを表とみなす。`\|` はセル内の `|` として扱い、出力では `\|` を `|` に戻した値を `rows` に入れる。`<br>` は改行に戻す
- **TSV / CSV**: テキストを空行で段落に分け、各段落について判定する。段落内の全行で列数が同じ・2 列以上・2 行以上なら表。CSV は RFC 4180（クォート内のカンマ・改行・`""`）で読む。クォート内の改行があるので CSV は行分割前に文字単位で読む
- 最初に見つかった表を返す（Markdown を本文全体から探し、無ければ段落ごとに TSV、次に CSV）
- **Markdown 出力**: 区切り行は `---` を列幅に合わせて伸ばす（最小 3）。各セルを `displayWidth` で右に空白を詰める

- [ ] **Step 1: 失敗するテストを書く**

```ts
// tests/shared/table.test.ts
import { parseTextTable, formatTable, displayWidth } from '../../src/shared/table'

test('markdown table round-trips to rows', () => {
  const t = parseTextTable('| 名前 | 数 |\n|---|:---:|\n| a\\|b | 1 |\n| c | 2<br>3 |')
  expect(t).toEqual({ format: 'markdown', rows: [['名前', '数'], ['a|b', '1'], ['c', '2\n3']] })
})
test('parseTable picks the first table inside prose', () => {
  const md = '以下が結果です。\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n補足です。\n\n| X | Y |\n|---|---|\n| 9 | 9 |'
  expect(parseTextTable(md)!.rows).toEqual([['A', 'B'], ['1', '2']])
})
test('tsv from a spreadsheet', () => {
  expect(parseTextTable('a\tb\tc\n1\t2\t3\n')).toEqual({ format: 'tsv', rows: [['a', 'b', 'c'], ['1', '2', '3']] })
})
test('csv quoted fields', () => {
  const t = parseTextTable('name,memo\n"Tanaka, T","line1\nline2"\n"say ""hi""",x')
  expect(t).toEqual({ format: 'csv', rows: [['name', 'memo'], ['Tanaka, T', 'line1\nline2'], ['say "hi"', 'x']] })
})
test('ragged rows are padded', () => {
  // Markdown では列数の少ない行を空セルで補う
  expect(parseTextTable('| a | b | c |\n|---|---|---|\n| 1 |')!.rows).toEqual([['a', 'b', 'c'], ['1', '', '']])
})
test.each(['Hello, world', 'a,b', 'これは、文章です。\nそして、続きです。と、思う', 'just text', '| only | header |'])(
  'prose with commas is not a table: %j', (s) => expect(parseTextTable(s)).toBeNull())
test('displayWidth counts fullwidth as 2', () => {
  expect(displayWidth('abc')).toBe(3)
  expect(displayWidth('東京都')).toBe(6)
  expect(displayWidth('Ｔｏ')).toBe(4)
})
test('markdown pads by display width', () => {
  expect(formatTable([['都市', 'n'], ['東京都', '1'], ['NY', '22']], 'markdown')).toBe(
    '| 都市   | n   |\n| ------ | --- |\n| 東京都 | 1   |\n| NY     | 22  |'
  )
})
test('markdown escapes pipes and newlines', () => {
  expect(formatTable([['h'], ['a|b\nc']], 'markdown')).toBe('| h         |\n| --------- |\n| a\\|b<br>c |')
})
test('csv quotes only when needed and uses CRLF', () => {
  expect(formatTable([['a', 'b,c'], ['say "hi"', 'x\ny']], 'csv')).toBe('a,"b,c"\r\n"say ""hi""","x\ny"')
})
test('tsv replaces tabs and newlines in cells with a space', () => {
  expect(formatTable([['a\tb', 'c\nd'], ['1', '2']], 'tsv')).toBe('a b\tc d\n1\t2')
})
test('round trip markdown -> csv -> markdown keeps cells', () => {
  const rows = [['名前', 'メモ'], ['a,b', 'x"y']]
  const csv = parseTextTable(formatTable(rows, 'csv'))!
  expect(csv.rows).toEqual(rows)
})
```

- [ ] **Step 2: 実行して失敗を確認** — `npm test -- tests/shared/table.test.ts` → FAIL（モジュールなし）。`tests/shared` が vitest の対象外なら `vitest.config.mts` の node 側 project に追加する
- [ ] **Step 3: `src/shared/table.ts` を実装**
- [ ] **Step 4: PASS を確認**、全体 `npm test` と `npm run typecheck`
- [ ] **Step 5: Commit** — `git commit -m "feat: 表の読み取り（Markdown/TSV/CSV）と書き出し"`

---

### Task 3: HTML の表と Item からの表の取り出し

**Files:**
- Create: `src/renderer/lib/htmlTable.ts`, `src/renderer/lib/tableOf.ts`
- Test: `tests/renderer/htmlTable.test.ts`

**Interfaces:**
- Consumes: `parseTextTable`, `ParsedTable`（Task 2）
- Produces:
  - `export function htmlTableRows(html: string): string[][] | null` — 最初の `<table>` を `DOMParser` で読む。`<th>`/`<td>` のテキスト（`<br>` は改行、前後の空白は除去）。`colspan="n"` は値のあとに `''` を n-1 個足す。2 行以上かつ 2 列以上でなければ null。列数を最大列数に揃える
  - `export function tableOf(item: Item): ParsedTable | null` — `item.kind` が `text` / `code` のときだけ。`item.html` があり `htmlTableRows` が表を返せば `{ format: 'html', rows }`、無ければ `parseTextTable(item.text ?? '')`

- [ ] **Step 1: 失敗するテストを書く**（jsdom）

```ts
test('simple html table', () => {
  expect(htmlTableRows('<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2<br>3</td></tr></table>'))
    .toEqual([['A', 'B'], ['1', '2\n3']])
})
test('excel-like html with style and colspan', () => {
  const html = '<html><head><style>td{mso-number-format:"\\@"}</style></head><body><table><tr><td colspan="2">見出し</td><td>C</td></tr><tr><td>1</td><td>2</td><td>3</td></tr></table></body></html>'
  expect(htmlTableRows(html)).toEqual([['見出し', '', 'C'], ['1', '2', '3']])
})
test('html without a table, or a 1x1 table, is null', () => {
  expect(htmlTableRows('<p>hello</p>')).toBeNull()
  expect(htmlTableRows('<table><tr><td>x</td></tr></table>')).toBeNull()
})
test('tableOf prefers html over text', () => {
  const item = { kind: 'text', text: 'A\tB\n1\t2', html: '<table><tr><td>X</td><td>Y</td></tr><tr><td>1</td><td>2</td></tr></table>' } as Item
  expect(tableOf(item)).toEqual({ format: 'html', rows: [['X', 'Y'], ['1', '2']] })
})
test('tableOf falls back to text and ignores non-text kinds', () => {
  expect(tableOf({ kind: 'text', text: 'A\tB\n1\t2', html: null } as Item)!.format).toBe('tsv')
  expect(tableOf({ kind: 'url', text: 'https://a,b', html: null } as Item)).toBeNull()
})
```

- [ ] **Step 2: FAIL を確認** — `npm test -- tests/renderer/htmlTable.test.ts`
- [ ] **Step 3: 実装**
- [ ] **Step 4: PASS を確認**、全体とタイプチェック
- [ ] **Step 5: Commit** — `git commit -m "feat: HTML の表の読み取りと Item からの表の取り出し"`

---

### Task 4: メイン側 `copyText`（変換結果を保存・コピー・閉じる）

**Files:**
- Modify: `src/main/clipboard/snapshot.ts`, `src/main/ipc.ts`, `src/main/index.ts`（配線）, `src/preload/index.ts`, `src/shared/types.ts`
- Test: `tests/main/ipc.test.ts`, `tests/main/snapshot.test.ts`

**Interfaces:**
- Consumes: 既存の `ItemRepository.upsert/get/markUsed`、`ClipboardWatcher.expectSelfWrite`、`writeItem`
- Produces:
  - `export function textItem(text: string, extra?: { html?: string | null; rtf?: string | null }): NewItem`（`snapshot.ts`。`readSnapshot` のテキスト分岐もこれを使う。`kind`/`lang` は `classifyText`、`contentHash = sha256(`${kind}:${text}`)` は今と同じ）
  - `IpcDeps.repo` に `upsert` を追加し、ハンドラ `copyText(text: string): Promise<CopyResult>`:
    空白だけなら `{ ok: false }` → `repo.upsert(textItem(text))` → `repo.get(id)` → `expectSelfWrite(item.contentHash)` → `writeItem(item)`（false なら `{ ok: false }`、ウィンドウは閉じない）→ `markUsed(id)` → `hideWindow()` → `notifyChanged()` → `{ ok: true }`
  - IPC チャンネル `items:copyText`、`ClipperApi.copyText(text: string): Promise<CopyResult>`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('copyText: upsert -> expect(hash) -> write -> markUsed -> hide -> changed', ...)
  // calls が ['upsert', 'expect:<hash>', 'write:<id>', 'markUsed:<id>', 'hide', 'changed'] の順
test('copyText of whitespace is ok:false and touches nothing', ...)
test('copyText keeps the window open when nothing could be written', ...)
  // writeItem が false → { ok: false }、hide と changed は呼ばれない
test('textItem matches readSnapshot text items', ...)
  // 同じテキストで readSnapshot（偽ポート）と textItem の kind / lang / title / contentHash が一致
```

- [ ] **Step 2: FAIL を確認** — `npm test -- tests/main/ipc.test.ts tests/main/snapshot.test.ts`
- [ ] **Step 3: 実装**（`index.ts` の `registerIpc` に `repo.upsert` を渡す。`ipcMain.handle('items:copyText', (_e, text: string) => h.copyText(String(text)))`）
- [ ] **Step 4: PASS を確認**、全体とタイプチェック
- [ ] **Step 5: Commit** — `git commit -m "feat: 変換結果を履歴に保存してコピーする items:copyText"`

---

### Task 5: 右クリックメニュー・変換の実行・「表」の印

**Files:**
- Create: `src/renderer/components/ContextMenu.tsx`
- Modify: `src/renderer/App.tsx`, `src/renderer/components/CardGrid.tsx`, `src/renderer/components/Card.tsx`, `src/renderer/hooks/useKeyboard.ts`
- Test: `tests/renderer/contextMenu.test.tsx`, `tests/renderer/card.test.tsx`（追記）

**Interfaces:**
- Consumes: `tableOf`（Task 3）、`formatTable`、`OutputFormat`（Task 2）、`window.clipper.copyText`（Task 4）
- Produces:
  - `<ContextMenu x y item onPreview onCopy onConvert(to: OutputFormat) onDelete onClose />` — `item` から `tableOf` を求めて有効/無効を決める
  - `KeyboardActions` に `menuOpen: boolean`、`openMenuAtSelection: () => void` を追加

振る舞い:
- カードの `onContextMenu`: `preventDefault`、そのカードを選択、マウス位置にメニュー。画面外にはみ出す場合は内側へずらす
- グリッドにフォーカスがあるとき `Shift+F10` または `ContextMenu` キーで、選択中カードの左下付近にメニュー
- メニュー表示中: `↑↓` で移動（無効項目は飛ばす）、`→` / `Enter` で「表に変換」のサブメニューを開く、`←` でサブメニューを閉じる、`Enter` で実行、`Esc` で閉じる（ウィンドウは閉じない）、メニュー外クリックで閉じる。他のキーはメニューが受け取り、グリッドには渡さない
- サブメニューの元と同じ形式は無効。`html` 由来の表はどの出力も選べる
- 項目の実行: プレビュー → 既存のプレビューを開く、コピー → 既存の `copyAt`、削除 → 既存の削除（トースト含む）、変換 → `window.clipper.copyText(formatTable(rows, to))`。`ok:false` または表が読めないときはトースト「表として読み取れませんでした」（既存の notice トーストの仕組みに message を持たせて使う）
- 開いた・閉じたときのフォーカス: 閉じたらグリッドへ戻す
- Card: `tableOf(item)` が null でなければ右上に `<span>表</span>`（`text-[10px] text-muted`、枠や色付き背景なし）。`useMemo` で item ごとに 1 回

- [ ] **Step 1: 失敗するテストを書く**（App 全体を偽の `window.clipper` で描画する既存の流儀に合わせる）

```tsx
test('right-click selects the card and opens the menu', ...)
  // 2 枚目を右クリック → role="menu" が表示、2 枚目が選択状態
test('convert a TSV card to Markdown calls copyText with the formatted table', ...)
  // text 'A\tB\n1\t2' のカード → 表に変換 → Markdown 表 → copyText('| A   | B   |\n| --- | --- |\n| 1   | 2   |')
test('the source format is disabled, and non-table cards disable 表に変換', ...)
test('keyboard: Shift+F10 opens, arrows move, Enter runs, Escape closes without hiding the window', ...)
test('failed conversion shows 表として読み取れませんでした and keeps the window', ...)
  // copyText が { ok: false } → トースト、hideWindow は呼ばれない
test('Delete from the menu deletes and shows the undo toast', ...)
test('table card shows the 表 mark; plain text card does not', ...)  // card.test.tsx
```

- [ ] **Step 2: FAIL を確認** — `npm test -- tests/renderer/contextMenu.test.tsx tests/renderer/card.test.tsx`
- [ ] **Step 3: 実装**
- [ ] **Step 4: PASS を確認**、全体・タイプチェック・`npm run build`
- [ ] **Step 5: 見た目の確認** — 第 1 段階と同じく、使い捨てスクリプトでメニューを開いた状態のスクリーンショットをダーク／ライトで撮り、レポートに載せる（撮れなければ「要目視」に記載）
- [ ] **Step 6: Commit** — `git commit -m "feat: 右クリックメニューと表の変換、表の印"`

---

### Task 6: 仕上げ（README・パッケージ確認）

**Files:**
- Modify: `README.md`

- [ ] **Step 1: README のキー操作表に `Shift+F10` / メニューキー（右クリックメニュー）を追加し、「表の変換」の節を足す**（入力形式・出力形式・変換後にウィンドウが閉じること）
- [ ] **Step 2: `npm run dist:linux` が成功し、AppImage を隔離した HOME と `--user-data-dir` で起動、`printf 'A\tB\n1\t2' | wl-copy` → ウィンドウから変換 → `wl-paste` の内容が Markdown 表になっていることを確認**（ウィンドウ操作が自動でできない場合は、`items:copyText` を呼ぶ代わりに要目視に回す）
- [ ] **Step 3: Commit** — `git commit -m "docs: 表の変換と右クリックメニューを README に追加"`
