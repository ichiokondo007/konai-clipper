import { existsSync } from 'node:fs'
import { basename } from 'node:path'
import type { Item, ItemKind, SearchQuery } from '@shared/types'
import type { Db } from '../db/connection'

export type NewItem = Omit<Item, 'id' | 'createdAt' | 'lastUsedAt' | 'isSnippet' | 'isPinned' | 'filesMissing'>

interface Row {
  id: number; kind: string; title: string; text: string | null; html: string | null; rtf: string | null
  lang: string | null; image_path: string | null; thumb_path: string | null
  width: number | null; height: number | null; file_paths: string | null; content_hash: string
  created_at: number; last_used_at: number; is_snippet: number; is_pinned: number
}

const COLS = `id, kind, title, text, html, rtf, lang, image_path, thumb_path, width, height, file_paths,
  content_hash, created_at, last_used_at, is_snippet, is_pinned`

const fileNames = (paths: string[] | null): string =>
  (paths ?? []).map((p) => basename(p.replace(/\\/g, '/'))).join(' ')

export class ItemRepository {
  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {}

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
             content_hash, search_text, created_at, last_used_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          item.kind, item.title, item.text, item.html, item.rtf, item.lang, item.imagePath, item.thumbPath,
          item.width, item.height, item.filePaths ? JSON.stringify(item.filePaths) : null,
          item.contentHash, searchText, t, t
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

  /** 未削除の file アイテムに記録されたパスか（完全一致）。 */
  hasFilePath(path: string): boolean {
    const rows = this.db.sqlite
      .prepare('SELECT file_paths FROM items WHERE deleted_at IS NULL AND file_paths IS NOT NULL AND instr(file_paths, ?) > 0')
      .all(JSON.stringify(path)) as { file_paths: string }[]
    return rows.some((r) => (JSON.parse(r.file_paths) as string[]).includes(path))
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
    params.push(q.limit)
    const rows = this.db.sqlite
      .prepare(`SELECT ${COLS} FROM items WHERE ${where.join(' AND ')} ORDER BY last_used_at DESC, id DESC LIMIT ?`)
      .all(...params) as Row[]
    return rows.map((r) => this.toItem(r))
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

  /** 論理削除済みの行を物理削除し、消すべき画像・サムネイルのパスを返す。 */
  purgeDeleted(): string[] {
    const { sqlite } = this.db
    return sqlite.transaction(() => {
      const rows = sqlite
        .prepare('SELECT image_path, thumb_path FROM items WHERE deleted_at IS NOT NULL')
        .all() as { image_path: string | null; thumb_path: string | null }[]
      sqlite.prepare('DELETE FROM items WHERE deleted_at IS NOT NULL').run()
      return rows.flatMap((r) => [r.image_path, r.thumb_path]).filter((p): p is string => !!p)
    })()
  }

  private toItem(r: Row): Item {
    const filePaths = r.file_paths ? (JSON.parse(r.file_paths) as string[]) : null
    return {
      id: r.id, kind: r.kind as ItemKind, title: r.title, text: r.text, html: r.html, rtf: r.rtf, lang: r.lang,
      imagePath: r.image_path, thumbPath: r.thumb_path, width: r.width, height: r.height,
      filePaths, filesMissing: filePaths ? filePaths.some((p) => !existsSync(p)) : false,
      contentHash: r.content_hash, createdAt: r.created_at, lastUsedAt: r.last_used_at,
      isSnippet: r.is_snippet === 1, isPinned: r.is_pinned === 1
    }
  }
}
