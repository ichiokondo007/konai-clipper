import { describe, test, expect } from 'vitest'
import { openDb } from '../../src/main/db/connection'
import { ItemRepository, type NewItem } from '../../src/main/items/repository'
import { prune, retentionPreview } from '../../src/main/items/retention'

const DAY = 86_400_000
const NOW = 1_000 * DAY
const opts = { maxItems: 3, maxDays: 90 }
const item = (n: string, o: Partial<NewItem> = {}): NewItem => ({
  kind: 'text', title: n, text: n, html: null, rtf: null, lang: null,
  imagePath: null, thumbPath: null, width: null, height: null, filePaths: null, contentHash: n, ...o
})
const setup = () => {
  let t = NOW
  const db = openDb(':memory:')
  const repo = new ItemRepository(db, () => t)
  const add = (n: string, at: number, o: Partial<NewItem> = {}) => {
    t = at
    return repo.upsert(item(n, o)).id
  }
  const ids = (): number[] =>
    (db.sqlite.prepare('SELECT id FROM items ORDER BY id').all() as { id: number }[]).map((r) => r.id)
  return { db, repo, add, ids }
}

describe('prune', () => {
  test('keeps newest maxItems non-protected items', () => {
    const { db, add, ids } = setup()
    const all = [1, 2, 3, 4, 5].map((i) => add(`i${i}`, NOW - (6 - i) * 1000))
    prune(db, NOW, opts)
    expect(ids()).toEqual(all.slice(2))
  })

  test('removes items older than maxDays', () => {
    const { db, add, ids } = setup()
    const old = add('old', NOW - 91 * DAY)
    const fresh = add('fresh', NOW - 89 * DAY)
    prune(db, NOW, opts)
    expect(ids()).toEqual([fresh])
    expect(ids()).not.toContain(old)
  })

  test('never removes snippets or pinned items and does not count them', () => {
    const { db, add, ids } = setup()
    const sn = add('sn', NOW - 500 * DAY)
    const pin = add('pin', NOW - 500 * DAY)
    db.sqlite.prepare('UPDATE items SET is_snippet = 1 WHERE id = ?').run(sn)
    db.sqlite.prepare('UPDATE items SET is_pinned = 1 WHERE id = ?').run(pin)
    const rest = [1, 2, 3].map((i) => add(`r${i}`, NOW - (4 - i) * 1000))
    prune(db, NOW, opts)
    expect(ids()).toEqual([sn, pin, ...rest])
  })

  test('returns image and thumb paths of removed rows, including soft-deleted', () => {
    const { db, repo, add, ids } = setup()
    add('a', NOW - 91 * DAY, { kind: 'image', imagePath: '/i/a.png', thumbPath: '/t/a.png' })
    const b = add('b', NOW - 1000, { kind: 'image', imagePath: '/i/b.png', thumbPath: '/t/b.png' })
    const c = add('c', NOW - 500, { kind: 'image', imagePath: '/i/c.png', thumbPath: null })
    repo.softDelete(c)
    const keep = add('keep', NOW - 100, { imagePath: '/i/keep.png', thumbPath: '/t/keep.png' })
    const paths = prune(db, NOW + 61_000, opts)
    expect([...paths].sort()).toEqual(['/i/a.png', '/i/c.png', '/t/a.png'])
    expect(ids()).toEqual([b, keep])
  })

  test('soft-deleted rows inside the 60s undo window are kept', () => {
    const { db, repo, add, ids } = setup()
    const a = add('a', NOW - 10_000, { kind: 'image', imagePath: '/i/a.png', thumbPath: '/t/a.png' })
    repo.softDelete(a) // deleted_at = NOW - 10_000
    expect(prune(db, NOW + 40_000, opts)).toEqual([])
    expect(ids()).toEqual([a])
    expect(prune(db, NOW + 50_001, opts)).toEqual(['/i/a.png', '/t/a.png'])
    expect(ids()).toEqual([])
  })

  test('does not return paths a live row with the same content hash still uses', () => {
    const { db, repo, add, ids } = setup()
    const old = add('img', NOW - 200_000, { kind: 'image', imagePath: '/i/h.png', thumbPath: '/t/h.png' })
    repo.softDelete(old)
    const again = add('img', NOW - 1000, { kind: 'image', imagePath: '/i/h.png', thumbPath: '/t/h.png' })
    expect(again).not.toBe(old)
    expect(prune(db, NOW, opts)).toEqual([])
    expect(ids()).toEqual([again])
  })

  test('an old item unpinned or removed from snippets survives the next prune', () => {
    const { db, repo, add } = setup()
    const a = add('a', NOW - 100 * DAY)
    const b = add('b', NOW - 100 * DAY)
    repo.setPinned(a, true)
    repo.makeSnippet(b, null)
    add('now', NOW) // 時計を現在に進める
    repo.setPinned(a, false)
    repo.unsnippet(b)
    prune(db, NOW, { maxItems: 10000, maxDays: 90 })
    expect(repo.get(a)).not.toBeNull()
    expect(repo.get(b)).not.toBeNull()
  })
})

describe('retentionPreview', () => {
  test('does not count soft-deleted, pinned or snippet rows', () => {
    const { db, repo, add } = setup()
    for (let i = 1; i <= 5; i++) add(`i${i}`, NOW - (6 - i) * 1000)
    repo.softDelete(add('gone', NOW - 200 * DAY))
    repo.setPinned(add('pin', NOW - 300 * DAY), true)
    repo.makeSnippet(add('snip', NOW - 300 * DAY), null)
    expect(retentionPreview(db, NOW, opts)).toBe(2) // only i1, i2 are over maxItems=3
  })
  test('equals the live rows removed by prune', () => {
    const { db, repo, add } = setup()
    for (let i = 1; i <= 6; i++) add(`i${i}`, NOW - (7 - i) * 1000)
    add('stale', NOW - 100 * DAY)
    const keep = add('kept', NOW - 400 * DAY)
    repo.setPinned(keep, true)
    const live = (): number => (db.sqlite.prepare('SELECT COUNT(*) AS n FROM items WHERE deleted_at IS NULL').get() as { n: number }).n
    const preview = retentionPreview(db, NOW, opts)
    const before = live()
    prune(db, NOW, opts)
    expect(before - live()).toBe(preview)
    expect(preview).toBeGreaterThan(0)
  })
})
