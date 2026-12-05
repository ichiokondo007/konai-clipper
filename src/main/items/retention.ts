import type { Db } from '../db/connection'

const DAY_MS = 86_400_000

/**
 * 件数・日数の上限を超えた履歴と、論理削除済みの行を物理削除し、消すべき画像・サムネイルのパスを返す。
 * スニペットとピン留めは対象外で、件数の数え方にも含めない。
 */
export function prune(db: Db, now: number, opts: { maxItems: number; maxDays: number }): string[] {
  const { sqlite } = db
  return sqlite.transaction(() => {
    const cutoff = now - opts.maxDays * DAY_MS
    const target = `deleted_at IS NOT NULL OR (is_snippet = 0 AND is_pinned = 0 AND (
        last_used_at < ?
        OR id NOT IN (
          SELECT id FROM items WHERE deleted_at IS NULL AND is_snippet = 0 AND is_pinned = 0
          ORDER BY last_used_at DESC, id DESC LIMIT ?)))`
    const rows = sqlite
      .prepare(`SELECT image_path, thumb_path FROM items WHERE ${target}`)
      .all(cutoff, opts.maxItems) as { image_path: string | null; thumb_path: string | null }[]
    sqlite.prepare(`DELETE FROM items WHERE ${target}`).run(cutoff, opts.maxItems)
    return rows.flatMap((r) => [r.image_path, r.thumb_path]).filter((p): p is string => !!p)
  })()
}
