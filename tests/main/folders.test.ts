import { describe, test, expect } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { openDb, type Db } from '../../src/main/db/connection'
import { migrations } from '../../src/main/db/migrations'
import { FolderRepository } from '../../src/main/items/folders'
import { ItemRepository, type NewItem } from '../../src/main/items/repository'
import type { Folder, FolderResult } from '../../src/shared/types'

const base = (o: Partial<NewItem> = {}): NewItem => ({
  kind: 'text', title: 'hello', text: 'hello', html: null, rtf: null, lang: null,
  imagePath: null, thumbPath: null, width: null, height: null, filePaths: null, contentHash: 'h1', ...o
})
const idOf = (r: FolderResult): number => (r as { folder: Folder }).folder.id

/** 項目を作ってスニペット化し、区分を付ける（deleted なら削除済みにする） */
function snippet(db: Db, hash: string, folderId: number | null, deleted = false): number {
  const { id } = new ItemRepository(db, () => 1000).upsert(base({ title: hash, text: hash, contentHash: hash }))
  db.sqlite.prepare('UPDATE items SET is_snippet = 1, folder_id = ?, deleted_at = ? WHERE id = ?').run(folderId, deleted ? 5 : null, id)
  return id
}

describe('FolderRepository', () => {
  test('create validates name, parent, depth and sibling uniqueness (case-insensitive)', () => {
    const f = new FolderRepository(openDb(':memory:'))
    const dev = f.create(' Dev ', null)
    expect(dev).toMatchObject({ ok: true, folder: { name: 'Dev', parentId: null } })
    const devId = idOf(dev)
    expect(f.create('dev', null)).toEqual({ ok: false, reason: 'duplicate' })
    expect(f.create('dev', devId)).toMatchObject({ ok: true })
    expect(f.create('a/b', null)).toEqual({ ok: false, reason: 'invalid' })
    expect(f.create('x', 999)).toEqual({ ok: false, reason: 'missing' })
    const l2 = idOf(f.create('L2', devId))
    const l3 = idOf(f.create('L3', l2))
    expect(f.create('L4', l3)).toEqual({ ok: false, reason: 'depth' })
  })

  test('rename keeps rules; renaming to own name with other case succeeds', () => {
    const f = new FolderRepository(openDb(':memory:'))
    const dev = idOf(f.create('Dev', null))
    const other = idOf(f.create('Other', null))
    expect(f.rename(dev, 'DEV')).toMatchObject({ ok: true, folder: { id: dev, name: 'DEV' } })
    expect(f.rename(dev, 'other')).toEqual({ ok: false, reason: 'duplicate' })
    expect(f.rename(dev, '  ')).toEqual({ ok: false, reason: 'invalid' })
    expect(f.rename(999, 'z')).toEqual({ ok: false, reason: 'missing' })
    expect(f.list().find((x) => x.id === other)!.name).toBe('Other')
  })

  test('remove deletes the subtree and moves its snippets to 区分なし', () => {
    const db = openDb(':memory:')
    const f = new FolderRepository(db)
    const devId = idOf(f.create('Dev', null))
    const sqlId = idOf(f.create('SQL', devId))
    snippet(db, 'a', sqlId)
    snippet(db, 'b', sqlId)
    snippet(db, 'c', devId)
    snippet(db, 'd', devId, true)
    expect(f.remove(devId)).toBe(3)
    expect(f.list()).toEqual([])
    expect(f.counts()).toEqual({ byFolder: {}, none: 3 })
    expect(f.remove(devId)).toBe(0)
  })

  test('counts ignores history items and deleted rows', () => {
    const db = openDb(':memory:')
    const f = new FolderRepository(db)
    const dev = idOf(f.create('Dev', null))
    snippet(db, 'a', dev)
    snippet(db, 'b', null)
    snippet(db, 'c', dev, true)
    const { id } = new ItemRepository(db, () => 1000).upsert(base({ contentHash: 'hist' }))
    db.sqlite.prepare('UPDATE items SET folder_id = ? WHERE id = ?').run(dev, id)
    expect(f.counts()).toEqual({ byFolder: { [dev]: 1 }, none: 1 })
  })

  test('migration 3 keeps existing rows (folder_id null)', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'folders-')), 'db.sqlite')
    const raw = new Database(file)
    raw.exec(migrations[0])
    raw.exec(migrations[1])
    raw.pragma('user_version = 2')
    raw.prepare(
      `INSERT INTO items (kind, title, content_hash, created_at, last_used_at) VALUES ('text', 't', 'h', 1, 1)`
    ).run()
    raw.close()
    const db = openDb(file)
    expect(db.sqlite.pragma('user_version', { simple: true })).toBe(migrations.length)
    expect(db.sqlite.prepare('SELECT folder_id FROM items').all()).toEqual([{ folder_id: null }])
    db.sqlite.close()
  })
})
