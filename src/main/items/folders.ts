import type { Db } from '../db/connection'
import type { Folder, FolderCounts, FolderResult } from '../../shared/types'
import { MAX_FOLDER_DEPTH, folderDepth, normalizeFolderName } from '../../shared/folder'

interface Row { id: number; parent_id: number | null; name: string }
const toFolder = (r: Row): Folder => ({ id: r.id, parentId: r.parent_id, name: r.name })

/** 区分（3 段までの階層フォルダ）の永続化。子孫の削除と項目の「区分なし」化は外部キーに任せる */
export class FolderRepository {
  constructor(private db: Db, private now: () => number = Date.now) {}

  list(): Folder[] {
    return (this.db.sqlite.prepare('SELECT id, parent_id, name FROM folders ORDER BY id').all() as Row[]).map(toFolder)
  }

  create(name: string, parentId: number | null): FolderResult {
    const n = normalizeFolderName(name)
    if (n === null) return { ok: false, reason: 'invalid' }
    const { sqlite } = this.db
    return sqlite.transaction((): FolderResult => {
      if (parentId !== null) {
        const list = this.list()
        if (!list.some((f) => f.id === parentId)) return { ok: false, reason: 'missing' }
        if (folderDepth(list, parentId) >= MAX_FOLDER_DEPTH) return { ok: false, reason: 'depth' }
      }
      if (this.siblingExists(parentId, n, null)) return { ok: false, reason: 'duplicate' }
      const info = sqlite.prepare('INSERT INTO folders (parent_id, name, created_at) VALUES (?, ?, ?)').run(parentId, n, this.now())
      return { ok: true, folder: { id: Number(info.lastInsertRowid), parentId, name: n } }
    })()
  }

  rename(id: number, name: string): FolderResult {
    const n = normalizeFolderName(name)
    if (n === null) return { ok: false, reason: 'invalid' }
    const { sqlite } = this.db
    return sqlite.transaction((): FolderResult => {
      const row = sqlite.prepare('SELECT id, parent_id, name FROM folders WHERE id = ?').get(id) as Row | undefined
      if (!row) return { ok: false, reason: 'missing' }
      if (this.siblingExists(row.parent_id, n, id)) return { ok: false, reason: 'duplicate' }
      sqlite.prepare('UPDATE folders SET name = ? WHERE id = ?').run(n, id)
      return { ok: true, folder: { id, parentId: row.parent_id, name: n } }
    })()
  }

  /** 子孫ごと削除し、「区分なし」に移ったスニペット（削除済みを除く）の件数を返す。無い id は 0 */
  remove(id: number): number {
    const { sqlite } = this.db
    return sqlite.transaction(() => {
      const moved = (sqlite
        .prepare(
          `WITH RECURSIVE sub(id) AS (
             SELECT id FROM folders WHERE id = ?
             UNION ALL SELECT f.id FROM folders f JOIN sub ON f.parent_id = sub.id)
           SELECT COUNT(*) AS n FROM items
           WHERE is_snippet = 1 AND deleted_at IS NULL AND folder_id IN (SELECT id FROM sub)`
        )
        .get(id) as { n: number }).n
      sqlite.prepare('DELETE FROM folders WHERE id = ?').run(id)
      return moved
    })()
  }

  counts(): FolderCounts {
    const rows = this.db.sqlite
      .prepare('SELECT folder_id, COUNT(*) AS n FROM items WHERE is_snippet = 1 AND deleted_at IS NULL GROUP BY folder_id')
      .all() as { folder_id: number | null; n: number }[]
    const out: FolderCounts = { byFolder: {}, none: 0 }
    for (const r of rows) {
      if (r.folder_id === null) out.none = r.n
      else out.byFolder[r.folder_id] = r.n
    }
    return out
  }

  private siblingExists(parentId: number | null, name: string, exceptId: number | null): boolean {
    return !!this.db.sqlite
      .prepare('SELECT 1 FROM folders WHERE IFNULL(parent_id, 0) = ? AND name = ? COLLATE NOCASE AND id IS NOT ?')
      .get(parentId ?? 0, name, exceptId)
  }
}
