import { existsSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { CATEGORIES, type Category, type CategoryCounts, type Item, type ItemKind, type SearchQuery } from '@shared/types'
import type { Db } from '../db/connection'
import { categoryOf } from './category'

export type NewItem = Omit<Item, 'id' | 'createdAt' | 'lastUsedAt' | 'isSnippet' | 'isPinned' | 'folderId' | 'filesMissing' | 'category'>

interface Row {
  id: number; kind: string; title: string; text: string | null; html: string | null; rtf: string | null
  lang: string | null; image_path: string | null; thumb_path: string | null
  width: number | null; height: number | null; file_paths: string | null; content_hash: string
  created_at: number; last_used_at: number; is_snippet: number; is_pinned: number
  category: string | null
}

const COLS = `id, kind, title, text, html, rtf, lang, image_path, thumb_path, width, height, file_paths,
  content_hash, created_at, last_used_at, is_snippet, is_pinned, category`

/** 削除の取り消しを受け付ける時間。これより新しい論理削除行は物理削除しない。 */
export const UNDO_WINDOW_MS = 60_000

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
    for (const term of q.text.split(/\s+/).filter(Boolean)) {
      if ([...term].length >= 3) {
        where.push('id IN (SELECT rowid FROM items_fts WHERE items_fts MATCH ?)')
        params.push(`"${term.replace(/"/g, '""')}"`)
      } else {
        where.push(`search_text LIKE ? ESCAPE '\\'`)
        params.push(`%${term.replace(/[\\%_]/g, (c) => '\\' + c)}%`)
      }
    }
    if (q.category) {
      where.push('category = ?')
      params.push(q.category)
    }
    params.push(q.limit)
    const rows = this.db.sqlite
      .prepare(`SELECT ${COLS} FROM items WHERE ${where.join(' AND ')} ORDER BY last_used_at DESC, id DESC LIMIT ?`)
      .all(...params) as Row[]
    return rows.map((r) => this.toItem(r))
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
      folderId: null // Task 3 で folder_id 列から読む
    }
  }
}
