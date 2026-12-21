import { existsSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import {
  CATEGORIES, type Category, type CategoryCounts, type Item, type ItemKind, type SearchQuery, type SnippetUndo, type ClearPreview
} from '@shared/types'
import type { Db } from '../db/connection'
import { categoryOf } from './category'
import { UNDO_WINDOW_MS } from '@shared/limits'

export type NewItem = Omit<Item, 'id' | 'createdAt' | 'lastUsedAt' | 'isSnippet' | 'isPinned' | 'folderId' | 'filesMissing' | 'category'>

interface Row {
  id: number; kind: string; title: string; text: string | null; html: string | null; rtf: string | null
  lang: string | null; image_path: string | null; thumb_path: string | null
  width: number | null; height: number | null; file_paths: string | null; content_hash: string
  created_at: number; last_used_at: number; is_snippet: number; is_pinned: number
  category: string | null; folder_id: number | null
}

const COLS = `id, kind, title, text, html, rtf, lang, image_path, thumb_path, width, height, file_paths,
  content_hash, created_at, last_used_at, is_snippet, is_pinned, category, folder_id`

/** 削除の取り消しを受け付ける時間。これより新しい論理削除行は物理削除しない。 */
export { UNDO_WINDOW_MS }

export interface PathRow { image_path: string | null; thumb_path: string | null }

/** 画像ファイルは内容ハッシュ名なので、同じ内容を再コピーした行が同じファイルを指す。
 *  行を消した後に呼び、まだ残っている行が参照していないパスだけを返す。 */
export function unreferencedPaths(sqlite: Db['sqlite'], rows: PathRow[]): string[] {
  const paths = [...new Set(rows.flatMap((r) => [r.image_path, r.thumb_path]).filter((p): p is string => !!p))]
  const used = sqlite.prepare('SELECT 1 FROM items WHERE image_path = @p OR thumb_path = @p LIMIT 1')
  return paths.filter((p) => !used.get({ p }))
}

const fileNames = (paths: string[] | null): string =>
  (paths ?? []).map((p) => basename(p.replace(/\\/g, '/'))).join(' ')

const defaultIsDir = (p: string): boolean => {
  try { return statSync(p).isDirectory() } catch { return false }
}

export class ItemRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
    private readonly isDir: (path: string) => boolean = defaultIsDir
  ) {}

  upsert(item: NewItem): { id: number; created: boolean } {
    const { sqlite } = this.db
    const t = this.now()
    return sqlite.transaction(() => {
      const hit = sqlite.prepare('SELECT id FROM items WHERE content_hash = ? AND deleted_at IS NULL').get(item.contentHash) as
        | { id: number } | undefined
      if (hit) {
        sqlite.prepare('UPDATE items SET last_used_at = ? WHERE id = ?').run(t, hit.id)
        return { id: hit.id, created: false }
      }
      const searchText = [item.title, item.text ?? '', fileNames(item.filePaths)].filter(Boolean).join('\n')
      const r = sqlite
        .prepare(
          `INSERT INTO items (kind, title, text, html, rtf, lang, image_path, thumb_path, width, height, file_paths,
             content_hash, search_text, created_at, last_used_at, category)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          item.kind, item.title, item.text, item.html, item.rtf, item.lang, item.imagePath, item.thumbPath,
          item.width, item.height, item.filePaths ? JSON.stringify(item.filePaths) : null,
          item.contentHash, searchText, t, t, categoryOf(item, this.isDir)
        )
      return { id: Number(r.lastInsertRowid), created: true }
    })()
  }

  markUsed(id: number): void {
    this.db.sqlite.prepare('UPDATE items SET last_used_at = ? WHERE id = ? AND deleted_at IS NULL').run(this.now(), id)
  }

  /** 履歴の項目のピンを切り替える。外すときは最後に使った日時を今にする。同じ状態なら何もしない。 */
  setPinned(id: number, on: boolean): void {
    this.db.sqlite
      .prepare(
        `UPDATE items SET is_pinned = @on, last_used_at = CASE WHEN @on = 1 THEN last_used_at ELSE @now END
         WHERE id = @id AND deleted_at IS NULL AND is_snippet = 0 AND is_pinned <> @on`
      )
      .run({ id, on: on ? 1 : 0, now: this.now() })
  }

  /** 履歴の項目をスニペットにする（ピンは外れる）。対象外・区分が無いときは null で何も変えない。 */
  makeSnippet(id: number, folderId: number | null): SnippetUndo | null {
    const { sqlite } = this.db
    return sqlite.transaction((): SnippetUndo | null => {
      if (folderId !== null && !sqlite.prepare('SELECT 1 FROM folders WHERE id = ?').get(folderId)) return null
      const row = sqlite
        .prepare('SELECT is_pinned, last_used_at FROM items WHERE id = ? AND deleted_at IS NULL AND is_snippet = 0')
        .get(id) as { is_pinned: number; last_used_at: number } | undefined
      if (!row) return null
      sqlite.prepare('UPDATE items SET is_snippet = 1, is_pinned = 0, folder_id = ? WHERE id = ?').run(folderId, id)
      return { id, wasPinned: row.is_pinned === 1, lastUsedAt: row.last_used_at }
    })()
  }

  /** makeSnippet の取り消し。まだスニペットのままの未削除行だけ、登録前のピンと日時に戻す。 */
  undoSnippet(u: SnippetUndo): void {
    this.db.sqlite
      .prepare(
        `UPDATE items SET is_snippet = 0, folder_id = NULL, is_pinned = ?, last_used_at = ?
         WHERE id = ? AND deleted_at IS NULL AND is_snippet = 1`
      )
      .run(u.wasPinned ? 1 : 0, u.lastUsedAt, u.id)
  }

  /** スニペットを履歴に戻す。最後に使った日時を今にする。 */
  unsnippet(id: number): void {
    this.db.sqlite
      .prepare(
        'UPDATE items SET is_snippet = 0, folder_id = NULL, last_used_at = ? WHERE id = ? AND deleted_at IS NULL AND is_snippet = 1'
      )
      .run(this.now(), id)
  }

  /** スニペットの区分を変える。対象がスニペットでない・区分が無いときは false。 */
  moveToFolder(id: number, folderId: number | null): boolean {
    const { sqlite } = this.db
    return sqlite.transaction(() => {
      if (folderId !== null && !sqlite.prepare('SELECT 1 FROM folders WHERE id = ?').get(folderId)) return false
      const r = sqlite
        .prepare('UPDATE items SET folder_id = ? WHERE id = ? AND deleted_at IS NULL AND is_snippet = 1')
        .run(folderId, id)
      return r.changes > 0
    })()
  }

  get(id: number): Item | null {
    const row = this.db.sqlite.prepare(`SELECT ${COLS} FROM items WHERE id = ? AND deleted_at IS NULL`).get(id) as Row | undefined
    return row ? this.toItem(row) : null
  }

  findByHash(hash: string): Item | null {
    const row = this.db.sqlite
      .prepare(`SELECT ${COLS} FROM items WHERE content_hash = ? AND deleted_at IS NULL`)
      .get(hash) as Row | undefined
    return row ? this.toItem(row) : null
  }

  search(q: SearchQuery): Item[] {
    const where = ['deleted_at IS NULL', 'is_snippet = ?']
    const params: unknown[] = [q.tab === 'snippets' ? 1 : 0]
    this.addBodyTerms(q.text, where, params)
    if (q.category) {
      where.push('category = ?')
      params.push(q.category)
    }
    if (q.tab === 'snippets' && q.folder !== undefined) {
      if (q.folder === 'none') {
        where.push('folder_id IS NULL')
      } else {
        where.push(`folder_id IN (WITH RECURSIVE sub(id) AS (
          SELECT id FROM folders WHERE id = ?
          UNION ALL SELECT f.id FROM folders f JOIN sub ON f.parent_id = sub.id
        ) SELECT id FROM sub)`)
        params.push(q.folder)
      }
    }
    params.push(q.limit)
    const order = q.tab === 'snippets' ? 'last_used_at DESC, id DESC' : 'is_pinned DESC, last_used_at DESC, id DESC'
    const rows = this.db.sqlite
      .prepare(`SELECT ${COLS} FROM items WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`)
      .all(...params) as Row[]
    return rows.map((r) => this.toItem(r))
  }

  /** 本文の検索語の条件を where / params に足す。3 文字以上は全文検索、それ未満は部分一致 */
  private addBodyTerms(text: string, where: string[], params: unknown[]): void {
    for (const term of text.split(/\s+/).filter(Boolean)) {
      if ([...term].length >= 3) {
        where.push('id IN (SELECT rowid FROM items_fts WHERE items_fts MATCH ?)')
        params.push(`"${term.replace(/"/g, '""')}"`)
      } else {
        where.push(`search_text LIKE ? ESCAPE '\\'`)
        params.push(`%${term.replace(/[\\%_]/g, (c) => '\\' + c)}%`)
      }
    }
  }

  /** 「履歴を消す」の対象（履歴タブのピン以外の未削除行で、keyword に一致するもの） */
  private clearTarget(keyword: string): { where: string; params: unknown[] } {
    const where = ['deleted_at IS NULL', 'is_snippet = 0', 'is_pinned = 0']
    const params: unknown[] = []
    this.addBodyTerms(keyword, where, params)
    return { where: where.join(' AND '), params }
  }

  clearPreview(keyword: string): ClearPreview {
    const { where, params } = this.clearTarget(keyword)
    const { sqlite } = this.db
    const count = (sqlite.prepare(`SELECT COUNT(*) AS n FROM items WHERE ${where}`).get(...params) as { n: number }).n
    const samples = (
      sqlite
        .prepare(`SELECT title FROM items WHERE ${where} ORDER BY last_used_at DESC, id DESC LIMIT 3`)
        .all(...params) as { title: string }[]
    ).map((r) => r.title)
    return { count, samples }
  }

  /** 対象を論理削除し、その id を返す（60 秒以内なら restoreMany で戻せる） */
  clearHistory(keyword: string): number[] {
    const { where, params } = this.clearTarget(keyword)
    const { sqlite } = this.db
    return sqlite.transaction(() => {
      const ids = (sqlite.prepare(`SELECT id FROM items WHERE ${where}`).all(...params) as { id: number }[]).map((r) => r.id)
      const upd = sqlite.prepare('UPDATE items SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL')
      const t = this.now()
      for (const id of ids) upd.run(t, id)
      return ids
    })()
  }

  restoreMany(ids: number[]): void {
    this.db.sqlite.transaction(() => {
      for (const id of ids) this.restore(id)
    })()
  }

  /** ピン・スニペット以外の未削除の件数 */
  historyCount(): number {
    return (this.db.sqlite.prepare('SELECT COUNT(*) AS n FROM items WHERE deleted_at IS NULL AND is_snippet = 0 AND is_pinned = 0').get() as { n: number }).n
  }

  /** category が NULL の行（列追加前に保存された行）を最大 batch 件埋め、埋めた件数を返す。 */
  backfillCategories(batch = 500): number {
    const { sqlite } = this.db
    return sqlite.transaction(() => {
      const rows = sqlite
        .prepare(`SELECT ${COLS} FROM items WHERE category IS NULL LIMIT ?`)
        .all(batch) as Row[]
      const upd = sqlite.prepare('UPDATE items SET category = ? WHERE id = ?')
      for (const r of rows) upd.run(this.categoryOfRow(r), r.id)
      return rows.length
    })()
  }

  countByCategory(tab: 'history' | 'snippets'): CategoryCounts {
    const { sqlite } = this.db
    const snippet = tab === 'snippets' ? 1 : 0
    const counts = { all: 0, ...Object.fromEntries(CATEGORIES.map((c) => [c, 0])) } as CategoryCounts
    const grouped = sqlite
      .prepare('SELECT category, COUNT(*) AS n FROM items WHERE deleted_at IS NULL AND is_snippet = ? AND category IS NOT NULL GROUP BY category')
      .all(snippet) as { category: Category; n: number }[]
    for (const g of grouped) {
      if (g.category in counts) counts[g.category] += g.n
      counts.all += g.n
    }
    const pending = sqlite
      .prepare(`SELECT ${COLS} FROM items WHERE deleted_at IS NULL AND is_snippet = ? AND category IS NULL`)
      .all(snippet) as Row[]
    for (const r of pending) {
      counts[this.categoryOfRow(r)]++
      counts.all++
    }
    return counts
  }

  softDelete(id: number): void {
    this.db.sqlite.prepare('UPDATE items SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(this.now(), id)
  }

  /** 同じ内容の未削除行が既にあれば何もしない。 */
  restore(id: number): void {
    this.db.sqlite
      .prepare(
        `UPDATE items SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM items o WHERE o.content_hash = items.content_hash AND o.deleted_at IS NULL)`
      )
      .run(id)
  }

  /** 削除から UNDO_WINDOW_MS 以上経った論理削除済みの行を物理削除し、消すべき画像・サムネイルのパスを返す。
   *  残っている行が参照しているパスは返さない。 */
  purgeDeleted(): string[] {
    const { sqlite } = this.db
    const cutoff = this.now() - UNDO_WINDOW_MS
    return sqlite.transaction(() => {
      const rows = sqlite
        .prepare('SELECT image_path, thumb_path FROM items WHERE deleted_at IS NOT NULL AND deleted_at < ?')
        .all(cutoff) as PathRow[]
      sqlite.prepare('DELETE FROM items WHERE deleted_at IS NOT NULL AND deleted_at < ?').run(cutoff)
      return unreferencedPaths(sqlite, rows)
    })()
  }

  private categoryOfRow(r: Row): Category {
    if (r.category) return r.category as Category
    return categoryOf(
      { kind: r.kind as ItemKind, text: r.text, filePaths: r.file_paths ? (JSON.parse(r.file_paths) as string[]) : null },
      this.isDir
    )
  }

  private toItem(r: Row): Item {
    const filePaths = r.file_paths ? (JSON.parse(r.file_paths) as string[]) : null
    return {
      id: r.id, kind: r.kind as ItemKind, category: this.categoryOfRow(r), title: r.title, text: r.text, html: r.html, rtf: r.rtf, lang: r.lang,
      imagePath: r.image_path, thumbPath: r.thumb_path, width: r.width, height: r.height,
      filePaths, filesMissing: filePaths ? filePaths.some((p) => !existsSync(p)) : false,
      contentHash: r.content_hash, createdAt: r.created_at, lastUsedAt: r.last_used_at,
      isSnippet: r.is_snippet === 1, isPinned: r.is_pinned === 1,
      folderId: r.folder_id
    }
  }
}
