import type { Db } from '../db/connection'
import { UNDO_WINDOW_MS, unreferencedPaths, type PathRow } from './repository'

const DAY_MS = 86_400_000

/** 上限（日数・件数）を超えた未削除の履歴。パラメータは (cutoff, maxItems) の順。prune と retentionPreview で共有する */
const EXPIRED = `(deleted_at IS NULL AND is_snippet = 0 AND is_pinned = 0 AND (
        last_used_at < ?
        OR id NOT IN (
          SELECT id FROM items WHERE deleted_at IS NULL AND is_snippet = 0 AND is_pinned = 0
          ORDER BY last_used_at DESC, id DESC LIMIT ?)))`

/** いま prune すると消える未削除の行数（論理削除済みは数えない） */
export function retentionPreview(db: Db, now: number, opts: { maxItems: number; maxDays: number }): number {
  const row = db.sqlite
    .prepare(`SELECT COUNT(*) AS n FROM items WHERE ${EXPIRED}`)
    .get(now - opts.maxDays * DAY_MS, opts.maxItems) as { n: number }
  return row.n
}

/**
 * 件数・日数の上限を超えた履歴と、削除から 60 秒（取り消し猶予）経った論理削除済みの行を物理削除し、消すべき画像・サムネイルのパスを返す。
 * スニペットとピン留めは対象外で、件数の数え方にも含めない。
 */
export function prune(db: Db, now: number, opts: { maxItems: number; maxDays: number }): string[] {
  const { sqlite } = db
  return sqlite.transaction(() => {
    const cutoff = now - opts.maxDays * DAY_MS
    const softCutoff = now - UNDO_WINDOW_MS
    const target = `(deleted_at IS NOT NULL AND deleted_at < ?) OR ${EXPIRED}`
    const rows = sqlite
      .prepare(`SELECT image_path, thumb_path FROM items WHERE ${target}`)
      .all(softCutoff, cutoff, opts.maxItems) as PathRow[]
    sqlite.prepare(`DELETE FROM items WHERE ${target}`).run(softCutoff, cutoff, opts.maxItems)
    return unreferencedPaths(sqlite, rows)
  })()
}
