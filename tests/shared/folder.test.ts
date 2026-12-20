import { describe, expect, test } from 'vitest'
import { folderDepth, folderPath, folderTree, normalizeFolderName, subtreeCount, subtreeIds } from '../../src/shared/folder'
import type { Folder } from '../../src/shared/types'

const F: Folder[] = [
  { id: 1, parentId: null, name: 'Dev' }, { id: 2, parentId: 1, name: 'SQL' },
  { id: 3, parentId: 2, name: 'Postgres' }, { id: 4, parentId: null, name: 'あいさつ' }
]

describe('folder helpers', () => {
  test('normalizeFolderName', () => {
    expect(normalizeFolderName('  SQL ')).toBe('SQL')
    expect(normalizeFolderName('   ')).toBeNull()
    expect(normalizeFolderName('a/b')).toBeNull()
    expect(normalizeFolderName('あ'.repeat(40))).toBe('あ'.repeat(40))
    expect(normalizeFolderName('あ'.repeat(41))).toBeNull()
  })
  test('depth, path, subtree', () => {
    expect(folderDepth(F, 3)).toBe(3)
    expect(folderPath(F, 3)).toBe('Dev/SQL/Postgres')
    expect(folderPath(F, null)).toBe('')
    expect(folderPath(F, 99)).toBe('')
    expect(subtreeIds(F, 1).sort()).toEqual([1, 2, 3])
    expect(subtreeCount(F, { byFolder: { 1: 2, 3: 5, 4: 1 }, none: 0 }, 1)).toBe(7)
  })
  test('folderTree nests children and sorts siblings by name', () => {
    const t = folderTree(F)
    expect(t.map((n) => n.folder.name)).toEqual(['Dev', 'あいさつ'])
    expect(t[0].children[0].children[0]).toMatchObject({ folder: { id: 3 }, depth: 3 })
  })
})
