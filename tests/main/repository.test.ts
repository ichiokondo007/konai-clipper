import { describe, test, expect } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb } from '../../src/main/db/connection'
import { ItemRepository, type NewItem } from '../../src/main/items/repository'

const base = (o: Partial<NewItem> = {}): NewItem => ({
  kind: 'text', title: 'hello', text: 'hello', html: null, rtf: null, lang: null,
  imagePath: null, thumbPath: null, width: null, height: null, filePaths: null, contentHash: 'h1', ...o
})
const hist = (limit = 50) => ({ text: '', tab: 'history' as const, limit })
const q = (text: string) => ({ text, tab: 'history' as const, limit: 50 })
const mk = (now: () => number = () => 1000) => new ItemRepository(openDb(':memory:'), now)
const txt = (text: string, hash = text) => base({ title: text, text, contentHash: hash })

describe('ItemRepository', () => {
  test('upsert of same hash bumps lastUsedAt instead of inserting', () => {
    let t = 1000
    const repo = new ItemRepository(openDb(':memory:'), () => t)
    const a = repo.upsert(base())
    t = 2000
    const b = repo.upsert(base())
    expect(a.created).toBe(true)
    expect(b).toEqual({ id: a.id, created: false })
    expect(repo.get(a.id)!.lastUsedAt).toBe(2000)
    expect(repo.get(a.id)!.createdAt).toBe(1000)
    expect(repo.search(hist())).toHaveLength(1)
  })

  test('search orders by lastUsedAt desc and markUsed moves to top', () => {
    let t = 1000
    const repo = new ItemRepository(openDb(':memory:'), () => t)
    const a = repo.upsert(txt('first'))
    t = 2000
    const b = repo.upsert(txt('second'))
    expect(repo.search(hist()).map((i) => i.id)).toEqual([b.id, a.id])
    t = 3000
    repo.markUsed(a.id)
    expect(repo.search(hist()).map((i) => i.id)).toEqual([a.id, b.id])
  })

  test('search finds 3+ char Japanese substring via FTS', () => {
    const repo = mk()
    repo.upsert(txt('定例ミーティング議事録'))
    expect(repo.search(q('ミーティング'))).toHaveLength(1)
  })

  test('search finds 2-char Japanese query', () => {
    const repo = mk()
    repo.upsert(txt('定例ミーティング議事録'))
    expect(repo.search(q('議事'))).toHaveLength(1)
    expect(repo.search(q('存在'))).toHaveLength(0)
  })

  test('LIKE wildcards in short queries are literal', () => {
    const repo = mk()
    repo.upsert(txt('abc'))
    expect(repo.search(q('%'))).toHaveLength(0)
    expect(repo.search(q('_'))).toHaveLength(0)
  })

  test('search treats FTS syntax as literal', () => {
    const repo = mk()
    repo.upsert(txt('a "quoted" (x) -y*'))
    expect(repo.search(q('"quoted"'))).toHaveLength(1)
    expect(repo.search(q('(x)'))).toHaveLength(1)
    expect(repo.search(q('-y*'))).toHaveLength(1)
    expect(repo.search(q('zzz'))).toHaveLength(0)
  })

  test('search ANDs multiple words', () => {
    const repo = mk()
    repo.upsert(txt('docker compose up'))
    repo.upsert(txt('docker run'))
    const r = repo.search(q('docker compose'))
    expect(r).toHaveLength(1)
    expect(r[0].text).toBe('docker compose up')
  })

  test('tab separates history and snippets', () => {
    const db = openDb(':memory:')
    const repo = new ItemRepository(db, () => 1)
    const a = repo.upsert(txt('one'))
    db.sqlite.prepare('UPDATE items SET is_snippet = 1 WHERE id = ?').run(a.id)
    expect(repo.search(hist())).toHaveLength(0)
    expect(repo.search({ text: '', tab: 'snippets', limit: 50 })).toHaveLength(1)
    expect(repo.get(a.id)!.isSnippet).toBe(true)
  })

  test('softDelete hides from search, restore brings it back', () => {
    const repo = mk()
    const a = repo.upsert(txt('keep me'))
    repo.softDelete(a.id)
    expect(repo.search(hist())).toHaveLength(0)
    expect(repo.search(q('keep'))).toHaveLength(0)
    repo.restore(a.id)
    expect(repo.search(hist())).toHaveLength(1)
    expect(repo.search(q('keep'))).toHaveLength(1)
  })

  test('after softDelete, same content can be inserted as new row', () => {
    const repo = mk()
    const a = repo.upsert(base())
    repo.softDelete(a.id)
    const b = repo.upsert(base())
    expect(b.created).toBe(true)
    expect(b.id).not.toBe(a.id)
    expect(repo.findByHash('h1')!.id).toBe(b.id)
  })

  test('restore is a no-op when a live row with the same hash now exists', () => {
    const repo = mk()
    const a = repo.upsert(base())
    repo.softDelete(a.id)
    repo.upsert(base())
    expect(() => repo.restore(a.id)).not.toThrow()
    expect(repo.search(hist())).toHaveLength(1)
  })

  const imgRow = (hash = 'img') =>
    base({ kind: 'image', text: null, imagePath: `/x/${hash}.png`, thumbPath: `/t/${hash}.png`, contentHash: hash })

  test('purgeDeleted removes rows deleted before the undo window and returns image paths', () => {
    let t = 1000
    const repo = mk(() => t)
    const a = repo.upsert(imgRow())
    const live = repo.upsert(txt('live'))
    repo.softDelete(a.id)
    t += 60_001
    expect(repo.purgeDeleted().sort()).toEqual(['/t/img.png', '/x/img.png'])
    expect(repo.get(a.id)).toBeNull()
    expect(repo.get(live.id)).not.toBeNull()
    expect(repo.purgeDeleted()).toEqual([])
  })

  test('purgeDeleted keeps rows still inside the 60s undo window', () => {
    let t = 1000
    const repo = mk(() => t)
    const a = repo.upsert(imgRow())
    repo.softDelete(a.id)
    t += 59_000
    expect(repo.purgeDeleted()).toEqual([])
    repo.restore(a.id)
    expect(repo.get(a.id)).not.toBeNull()
  })

  test('purgeDeleted does not return paths still used by a live row with the same content hash', () => {
    let t = 1000
    const repo = mk(() => t)
    const a = repo.upsert(imgRow())
    repo.softDelete(a.id)
    t += 1000
    const again = repo.upsert(imgRow()) // re-copied: new live row, same files
    expect(again.id).not.toBe(a.id)
    t += 60_000
    expect(repo.purgeDeleted()).toEqual([])
    expect(repo.get(again.id)?.imagePath).toBe('/x/img.png')
  })

  test('file item reports filesMissing when a path does not exist', () => {
    const dir = mkdtempSync(join(tmpdir(), 'konai-'))
    const real = join(dir, 'report.txt')
    writeFileSync(real, 'x')
    const repo = mk()
    const a = repo.upsert(base({ kind: 'file', title: 'report.txt', text: null, filePaths: [real, '/no/such/file'], contentHash: 'f' }))
    const item = repo.get(a.id)!
    expect(item.filesMissing).toBe(true)
    expect(item.filePaths).toHaveLength(2)
    expect(repo.search(q('report'))[0].filesMissing).toBe(true)
    const b = repo.upsert(base({ kind: 'file', title: 'x', text: null, filePaths: [real], contentHash: 'f2' }))
    expect(repo.get(b.id)!.filesMissing).toBe(false)
  })

  test('markUsed does not bump soft-deleted rows', () => {
    let t = 1000
    const repo = new ItemRepository(openDb(':memory:'), () => t)
    const a = repo.upsert(txt('gone'))
    repo.softDelete(a.id)
    t = 5000
    repo.markUsed(a.id)
    const row = (repo as any).db.sqlite.prepare('SELECT last_used_at FROM items WHERE id = ?').get(a.id)
    expect(row.last_used_at).toBe(1000)
  })

  test('file names are searchable', () => {
    const repo = mk()
    repo.upsert(base({ kind: 'file', title: '1 file', text: null, filePaths: ['/home/u/見積書.pdf'], contentHash: 'f' }))
    expect(repo.search(q('見積書'))).toHaveLength(1)
  })

  test('search of 20000 rows returns within 50ms', () => {
    const db = openDb(':memory:')
    const repo = new ItemRepository(db, () => 1)
    db.sqlite.transaction(() => {
      for (let i = 0; i < 20000; i++) {
        repo.upsert(txt(i % 100 === 0 ? `議事録テンプレート ${i}` : `適当な本文 number ${i} lorem ipsum`, `h${i}`))
      }
    })()
    repo.search(q('テンプレ')) // warm-up
    const s = performance.now()
    const r = repo.search(q('テンプレ'))
    const ms = performance.now() - s
    expect(r).toHaveLength(50)
    expect(ms).toBeLessThan(50)

    repo.search(q('議事')) // 2文字クエリ（LIKE 経路）
    const s2 = performance.now()
    const r2 = repo.search(q('議事'))
    const ms2 = performance.now() - s2
    expect(r2).toHaveLength(50)
    expect(ms2).toBeLessThan(50)
  }, 60_000) // 投入に数秒かかるのでタイムアウトを延ばす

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
  test('countByCategory counts rows that still have a NULL category', () => {
    const db = openDb(':memory:')
    const repo = new ItemRepository(db, () => 1)
    repo.upsert(txt('npm test'))
    repo.upsert(txt('メモ'))
    db.sqlite.exec('UPDATE items SET category = NULL')
    expect(repo.countByCategory('history')).toMatchObject({ all: 2, cli: 1, text: 1 })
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
})
