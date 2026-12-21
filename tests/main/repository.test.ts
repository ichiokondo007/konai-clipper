import { describe, test, expect } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb } from '../../src/main/db/connection'
import { ItemRepository, type NewItem } from '../../src/main/items/repository'
import { FolderRepository } from '../../src/main/items/folders'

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

  test('empty history search is served by an index without a temp sort', () => {
    const db = openDb(':memory:')
    const repo = new ItemRepository(db, () => 1)
    // search が実際に組み立てた SQL と引数を横取りして、その実行計画を調べる
    let captured: { sql: string; params: unknown[] } | null = null
    const prepare = db.sqlite.prepare.bind(db.sqlite)
    db.sqlite.prepare = ((sql: string) => {
      const stmt = prepare(sql)
      if (!sql.includes('ORDER BY')) return stmt
      return { all: (...params: unknown[]) => ((captured = { sql, params }), stmt.all(...params)) }
    }) as typeof db.sqlite.prepare
    repo.search(hist())
    db.sqlite.prepare = prepare
    expect(captured).not.toBeNull()
    const { sql, params } = captured!
    const plan = (db.sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[]).map((r) => r.detail)
    expect(plan.join('\n')).toContain('items_history_order')
    expect(plan.join('\n')).not.toContain('TEMP B-TREE')
  })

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
  describe('pin / snippet / folder', () => {
    const setup = (start = 1000) => {
      let t = start
      const db = openDb(':memory:')
      const repo = new ItemRepository(db, () => t)
      const folders = new FolderRepository(db, () => t)
      const folder = (name: string, parent: number | null = null): number => {
        const r = folders.create(name, parent)
        if (!r.ok) throw new Error(r.reason)
        return r.folder.id
      }
      return { repo, folder, setNow: (n: number) => { t = n } }
    }

    test('history lists pinned items first, each group newest first', () => {
      const { repo, setNow } = setup()
      setNow(1000); const a = repo.upsert(txt('a')).id
      setNow(2000); repo.upsert(txt('b'))
      setNow(3000); repo.upsert(txt('c'))
      repo.setPinned(a, true)
      expect(repo.search(hist()).map((i) => i.title)).toEqual(['a', 'c', 'b'])
      expect(repo.search({ ...hist(), category: 'text' })[0].title).toBe('a')
    })

    test('unpinning moves the item to now; pinning twice does not touch lastUsedAt', () => {
      const { repo, setNow } = setup()
      const a = repo.upsert(txt('a')).id
      setNow(2000)
      repo.setPinned(a, true)
      setNow(3000)
      repo.setPinned(a, true)
      expect(repo.get(a)).toMatchObject({ isPinned: true, lastUsedAt: 1000 })
      setNow(4000)
      repo.setPinned(a, false)
      expect(repo.get(a)).toMatchObject({ isPinned: false, lastUsedAt: 4000 })
      setNow(5000)
      repo.setPinned(a, false)
      expect(repo.get(a)!.lastUsedAt).toBe(4000)
    })

    test('makeSnippet moves a history item to snippets, clears pin, and undo restores it exactly', () => {
      const { repo, folder, setNow } = setup()
      const a = repo.upsert(txt('a')).id
      const devId = folder('Dev')
      repo.setPinned(a, true)
      setNow(5000)
      const u = repo.makeSnippet(a, devId)
      expect(u).toEqual({ id: a, wasPinned: true, lastUsedAt: 1000 })
      expect(repo.search(hist()).map((i) => i.id)).not.toContain(a)
      expect(repo.search({ ...hist(), tab: 'snippets' })[0]).toMatchObject({ id: a, isPinned: false, folderId: devId })
      repo.undoSnippet(u!)
      expect(repo.get(a)).toMatchObject({ isSnippet: false, isPinned: true, folderId: null, lastUsedAt: 1000 })
    })

    test('makeSnippet rejects snippets, deleted rows and missing folders', () => {
      const { repo, folder } = setup()
      const a = repo.upsert(txt('a')).id
      const b = repo.upsert(txt('b')).id
      const c = repo.upsert(txt('c')).id
      const devId = folder('Dev')
      expect(repo.makeSnippet(a, 9999)).toBeNull()
      expect(repo.get(a)).toMatchObject({ isSnippet: false, folderId: null })
      expect(repo.makeSnippet(b, null)).not.toBeNull()
      expect(repo.makeSnippet(b, devId)).toBeNull()
      expect(repo.get(b)).toMatchObject({ isSnippet: true, folderId: null })
      repo.softDelete(c)
      expect(repo.makeSnippet(c, devId)).toBeNull()
      expect(repo.makeSnippet(12345, null)).toBeNull()
    })

    test('undoSnippet after unsnippet or delete does nothing', () => {
      const { repo, setNow } = setup()
      const a = repo.upsert(txt('a')).id
      const b = repo.upsert(txt('b')).id
      const ua = repo.makeSnippet(a, null)!
      const ub = repo.makeSnippet(b, null)!
      setNow(2000)
      repo.unsnippet(a)
      repo.setPinned(a, true)
      repo.undoSnippet(ua)
      expect(repo.get(a)).toMatchObject({ isSnippet: false, isPinned: true, lastUsedAt: 2000 })
      repo.softDelete(b)
      repo.undoSnippet(ub)
      expect(repo.get(b)).toBeNull()
      repo.restore(b)
      expect(repo.get(b)!.isSnippet).toBe(true)
    })

    test('unsnippet returns the item to the top of history', () => {
      const { repo, folder, setNow } = setup()
      const a = repo.upsert(txt('a')).id
      setNow(2000)
      repo.upsert(txt('b'))
      repo.makeSnippet(a, folder('Dev'))
      setNow(3000)
      repo.unsnippet(a)
      expect(repo.get(a)).toMatchObject({ isSnippet: false, folderId: null, lastUsedAt: 3000 })
      expect(repo.search(hist())[0].id).toBe(a)
      setNow(4000)
      repo.unsnippet(a)
      expect(repo.get(a)!.lastUsedAt).toBe(3000)
    })

    test('folder filter includes descendants; none means no folder; history ignores folder', () => {
      const { repo, folder } = setup()
      const devId = folder('Dev')
      const sqlId = folder('SQL', devId)
      const s1 = repo.upsert(txt('s1')).id
      const s2 = repo.upsert(txt('s2')).id
      const s3 = repo.upsert(txt('s3')).id
      const h = repo.upsert(txt('h')).id
      repo.makeSnippet(s1, devId); repo.makeSnippet(s2, sqlId); repo.makeSnippet(s3, null)
      const ids = (f: Partial<{ folder: number | 'none' }>) =>
        repo.search({ ...hist(), tab: 'snippets', ...f }).map((i) => i.id).sort()
      expect(ids({ folder: devId })).toEqual([s1, s2].sort())
      expect(ids({ folder: sqlId })).toEqual([s2])
      expect(ids({ folder: 'none' })).toEqual([s3])
      expect(ids({})).toEqual([s1, s2, s3].sort())
      expect(repo.search({ ...hist(), folder: devId }).map((i) => i.id)).toEqual([h])
      expect(repo.search({ ...hist(), folder: 'none' }).map((i) => i.id)).toEqual([h])
    })

    test('moveToFolder only for snippets and existing folders', () => {
      const { repo, folder } = setup()
      const devId = folder('Dev')
      const a = repo.upsert(txt('a')).id
      const b = repo.upsert(txt('b')).id
      repo.makeSnippet(a, null)
      expect(repo.moveToFolder(a, devId)).toBe(true)
      expect(repo.get(a)!.folderId).toBe(devId)
      expect(repo.moveToFolder(a, null)).toBe(true)
      expect(repo.get(a)!.folderId).toBeNull()
      expect(repo.moveToFolder(a, 9999)).toBe(false)
      expect(repo.moveToFolder(b, devId)).toBe(false)
      expect(repo.get(b)!.folderId).toBeNull()
      repo.softDelete(a)
      expect(repo.moveToFolder(a, devId)).toBe(false)
    })
  })
})

describe('clearHistory / clearPreview / restoreMany', () => {
  const seed = () => {
    let t = 1000
    const repo = new ItemRepository(openDb(':memory:'), () => t)
    const add = (text: string) => { t += 10; return repo.upsert(txt(text)).id }
    const a = add('git status')
    const b = add('git log')
    const c = add('hello world')
    const pinned = add('git pinned')
    repo.setPinned(pinned, true)
    const snip = add('git snippet')
    repo.makeSnippet(snip, null)
    const d = add('ab git')
    return { repo, a, b, c, pinned, snip, d, bump: (n: number) => (t = n) }
  }
  test('clearHistory(keyword) soft-deletes matches only; pins and snippets survive', () => {
    const { repo, a, b, c, pinned, d } = seed()
    expect(repo.clearHistory('git').sort()).toEqual([a, b, d].sort())
    expect(repo.get(c)).not.toBeNull()
    expect(repo.get(pinned)).not.toBeNull()
    expect(repo.search({ text: 'git', tab: 'snippets', limit: 10 })).toHaveLength(1)
    expect(repo.search(hist())).toHaveLength(2) // c + pinned
  })
  test('empty keyword targets all non-pinned history, not snippets', () => {
    const { repo, pinned, snip } = seed()
    expect(repo.clearHistory('')).toHaveLength(4)
    expect(repo.get(pinned)).not.toBeNull()
    expect(repo.get(snip)).not.toBeNull()
    expect(repo.historyCount()).toBe(0)
  })
  test('short keywords use substring match like search', () => {
    const { repo, d } = seed()
    expect(repo.clearHistory('ab')).toEqual([d])
  })
  test('restoreMany brings them back', () => {
    const { repo, a, b } = seed()
    const ids = repo.clearHistory('git')
    expect(repo.get(a)).toBeNull()
    repo.restoreMany(ids)
    expect(repo.get(a)).not.toBeNull()
    expect(repo.get(b)).not.toBeNull()
    expect(repo.clearHistory('git')).toHaveLength(3)
  })
  test('restoreMany handles many ids at once', () => {
    let t = 1000
    const repo = new ItemRepository(openDb(':memory:'), () => t)
    for (let i = 0; i < 3000; i++) { t++; repo.upsert(txt(`row ${i}`)) }
    const ids = repo.clearHistory('')
    expect(ids).toHaveLength(3000)
    expect(repo.historyCount()).toBe(0)
    repo.restoreMany(ids)
    expect(repo.historyCount()).toBe(3000)
  })
  test('clearPreview counts and samples at most 3 titles, newest first', () => {
    const { repo } = seed()
    expect(repo.clearPreview('git')).toEqual({ count: 3, samples: ['ab git', 'git log', 'git status'] })
    const all = repo.clearPreview('')
    expect(all.count).toBe(4)
    expect(all.samples).toEqual(['ab git', 'hello world', 'git log'])
    expect(repo.clearPreview('zzzz')).toEqual({ count: 0, samples: [] })
  })
  test('historyCount excludes pinned, snippets and deleted', () => {
    const { repo, a } = seed()
    expect(repo.historyCount()).toBe(4)
    repo.softDelete(a)
    expect(repo.historyCount()).toBe(3)
  })
})

