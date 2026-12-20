import { describe, test, expect, vi } from 'vitest'
import type { Item, SnippetUndo } from '../../src/shared/types'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
const { createHandlers } = await import('../../src/main/ipc')

const item = { id: 7, contentHash: 'hash7' } as Item

const fakeCounts = { all: 3, text: 1, cli: 0, url: 2, notion: 0, file: 0, folder: 0, image: 0, other: 0 }

function setup(found: Item | null = item) {
  const calls: string[] = []
  const repo = {
    search: vi.fn(() => [item]),
    upsert: vi.fn(() => {
      calls.push('upsert')
      return { id: 7, created: true }
    }),
    get: vi.fn(() => found),
    markUsed: vi.fn((id: number) => void calls.push(`markUsed:${id}`)),
    countByCategory: vi.fn(() => fakeCounts),
    softDelete: vi.fn(),
    restore: vi.fn(),
    setPinned: vi.fn(),
    makeSnippet: vi.fn((): SnippetUndo | null => ({ id: 7, wasPinned: true, lastUsedAt: 1 })),
    undoSnippet: vi.fn(),
    unsnippet: vi.fn(),
    moveToFolder: vi.fn(() => true)
  }
  const folders = {
    list: vi.fn(() => []),
    create: vi.fn(() => ({ ok: true as const, folder: { id: 1, parentId: null, name: 'a' } })),
    rename: vi.fn(() => ({ ok: true as const, folder: { id: 1, parentId: null, name: 'b' } })),
    remove: vi.fn(() => 2),
    counts: vi.fn(() => ({ byFolder: {}, none: 0 }))
  }
  const watcher = { expectSelfWrite: vi.fn((h?: string) => void calls.push(`expect:${h}`)) }
  const writeItem = vi.fn(async (i: Item) => {
    calls.push(`write:${i.id}`)
    return true
  })
  const hideWindow = vi.fn(() => void calls.push('hide'))
  const notifyChanged = vi.fn(() => void calls.push('changed'))
  const getSettings = vi.fn()
  const updateSettings = vi.fn()
  let pinned = false
  const setPinned = vi.fn((on: boolean) => {
    pinned = on
  })
  const isPinned = vi.fn(() => pinned)
  const resizeBy = vi.fn()
  const saveImageAs = vi.fn(async (_src: string, _name: string): Promise<'saved' | 'canceled' | 'failed'> => 'saved')
  const h = createHandlers({ repo, folders, watcher, writeItem, hideWindow, notifyChanged, getSettings, updateSettings, setPinned, isPinned, resizeBy, saveImageAs })
  return { h, calls, repo, folders, notifyChanged, writeItem, updateSettings, setPinned, resizeBy, saveImageAs, hideWindow }
}

describe('ipc handlers', () => {
  test('copy: expectSelfWrite(hash) -> write -> markUsed -> hide -> changed', async () => {
    const { h, calls } = setup()
    await expect(h.copy(7)).resolves.toEqual({ ok: true })
    expect(calls).toEqual(['expect:hash7', 'write:7', 'markUsed:7', 'hide', 'changed'])
  })
  test('copy of unknown id is a no-op', async () => {
    const { h, calls, writeItem } = setup(null)
    await expect(h.copy(99)).resolves.toEqual({ ok: false })
    expect(calls).toEqual([])
    expect(writeItem).not.toHaveBeenCalled()
  })
  test('copy does not mark used / hide when the write fails', async () => {
    const { h, calls, writeItem } = setup()
    writeItem.mockRejectedValueOnce(new Error('boom'))
    await expect(h.copy(7)).rejects.toThrow('boom')
    expect(calls).toEqual(['expect:hash7'])
  })
  test('copy that wrote nothing: no markUsed, no hide, no notify, ok=false', async () => {
    const { h, calls, writeItem } = setup()
    writeItem.mockImplementationOnce(async (i: Item) => {
      calls.push(`write:${i.id}`)
      return false
    })
    await expect(h.copy(7)).resolves.toEqual({ ok: false })
    expect(calls).toEqual(['expect:hash7', 'write:7'])
  })
  test('copyText: upsert -> expect(hash) -> write -> markUsed -> hide -> changed', async () => {
    const { h, calls } = setup()
    await expect(h.copyText('a | b')).resolves.toEqual({ ok: true })
    expect(calls).toEqual(['upsert', 'expect:hash7', 'write:7', 'markUsed:7', 'hide', 'changed'])
  })
  test('copyText of whitespace or oversized text is ok:false and touches nothing', async () => {
    const { h, calls, writeItem } = setup()
    await expect(h.copyText('  \n\t')).resolves.toEqual({ ok: false, reason: 'invalid' })
    await expect(h.copyText('x'.repeat(5_000_001))).resolves.toEqual({ ok: false, reason: 'invalid' })
    expect(calls).toEqual([])
    expect(writeItem).not.toHaveBeenCalled()
  })
  test('copyText keeps the window open when nothing could be written', async () => {
    const { h, calls, writeItem } = setup()
    writeItem.mockImplementationOnce(async (i: Item) => {
      calls.push(`write:${i.id}`)
      return false
    })
    await expect(h.copyText('a | b')).resolves.toEqual({ ok: false, reason: 'write' })
    expect(calls).toEqual(['upsert', 'expect:hash7', 'write:7', 'changed']) // the inserted row must show up in the grid
  })
  test('delete / restore / search delegate to repo', () => {
    const { h, repo } = setup()
    h.delete(3)
    h.restore(3)
    expect(h.search({ text: 'a', tab: 'history', limit: 5 })).toEqual([item])
    expect(repo.softDelete).toHaveBeenCalledWith(3)
    expect(repo.restore).toHaveBeenCalledWith(3)
  })
  test('counts delegates to repo.countByCategory with the tab', () => {
    const { h, repo } = setup()
    expect(h.counts('snippets')).toBe(fakeCounts)
    expect(repo.countByCategory).toHaveBeenCalledWith('snippets')
  })
  test('updateUi passes only sidebarOpen/infoOpen booleans to updateSettings', () => {
    const { h, updateSettings } = setup()
    h.updateUi({ sidebarOpen: false, infoOpen: 'x', theme: 'dark', windowBounds: { x: 0 } } as never)
    expect(updateSettings).toHaveBeenCalledTimes(1)
    expect(updateSettings).toHaveBeenCalledWith({ sidebarOpen: false })
    h.updateUi({ infoOpen: true, sidebarOpen: true })
    expect(updateSettings).toHaveBeenLastCalledWith({ sidebarOpen: true, infoOpen: true })
  })
  test('updateUi with nothing valid does not call updateSettings', () => {
    const { h, updateSettings } = setup()
    h.updateUi({ sidebarOpen: 1, theme: 'dark' } as never)
    h.updateUi({} as never)
    h.updateUi(null as never)
    expect(updateSettings).not.toHaveBeenCalled()
  })

  test('resizeBy: passes only finite numbers through', () => {
    const { h, resizeBy } = setup()
    h.resizeBy(NaN, 10)
    h.resizeBy('5' as unknown as number, 10)
    h.resizeBy(10, Infinity)
    h.resizeBy(undefined as unknown as number, 3)
    expect(resizeBy).not.toHaveBeenCalled()
    h.resizeBy(-12, 34)
    expect(resizeBy).toHaveBeenCalledExactlyOnceWith(-12, 34)
  })
  test('setPinned: non-boolean is treated as false; returns the resulting value', () => {
    const { h, setPinned } = setup()
    expect(h.setPinned(true)).toBe(true)
    expect(h.isPinned()).toBe(true)
    expect(h.setPinned('yes' as unknown as boolean)).toBe(false)
    expect(setPinned).toHaveBeenLastCalledWith(false)
    expect(h.setPinned(1 as unknown as boolean)).toBe(false)
    expect(h.isPinned()).toBe(false)
  })

  test('saveImage: non-image or missing item does nothing and returns ok:false', async () => {
    for (const found of [null, { ...item, kind: 'text' } as Item, { ...item, kind: 'image', imagePath: null } as Item]) {
      const { h, saveImageAs } = setup(found)
      await expect(h.saveImage(7)).resolves.toEqual({ ok: false })
      expect(saveImageAs).not.toHaveBeenCalled()
    }
  })
  test('saveImage: passes the image path and a timestamped default name', async () => {
    const img = { ...item, kind: 'image', imagePath: '/data/images/abc.png', createdAt: new Date(2026, 11, 20, 9, 5, 7).getTime() } as Item
    const { h, saveImageAs, hideWindow } = setup(img)
    await expect(h.saveImage(7)).resolves.toEqual({ ok: true })
    expect(saveImageAs).toHaveBeenCalledExactlyOnceWith('/data/images/abc.png', 'konai-clipper-20261220-090507.png')
    expect(hideWindow).not.toHaveBeenCalled()
  })
  test('saveImage maps canceled / failed', async () => {
    const img = { ...item, kind: 'image', imagePath: '/data/images/abc.png', createdAt: 0 } as Item
    const { h, saveImageAs } = setup(img)
    saveImageAs.mockResolvedValueOnce('canceled')
    await expect(h.saveImage(7)).resolves.toEqual({ ok: false, canceled: true })
    saveImageAs.mockResolvedValueOnce('failed')
    await expect(h.saveImage(7)).resolves.toEqual({ ok: false })
  })

  test('organize handlers call the repositories and notify', async () => {
    const s = setup()
    s.h.setItemPinned(7, true)
    expect(s.repo.setPinned).toHaveBeenCalledWith(7, true)
    expect(s.h.makeSnippet(7, 3)).toEqual({ id: 7, wasPinned: true, lastUsedAt: 1 })
    expect(s.repo.makeSnippet).toHaveBeenCalledWith(7, 3)
    s.h.undoSnippet({ id: 7, wasPinned: true, lastUsedAt: 1 })
    expect(s.repo.undoSnippet).toHaveBeenCalledWith({ id: 7, wasPinned: true, lastUsedAt: 1 })
    s.h.unsnippet(7)
    expect(s.repo.unsnippet).toHaveBeenCalledWith(7)
    expect(s.h.moveToFolder(7, null)).toBe(true)
    expect(s.repo.moveToFolder).toHaveBeenCalledWith(7, null)
    expect(s.h.createFolder('a', null).ok).toBe(true)
    expect(s.folders.create).toHaveBeenCalledWith('a', null)
    expect(s.h.renameFolder(1, 'b').ok).toBe(true)
    expect(s.h.deleteFolder(1)).toBe(2)
    expect(s.h.listFolders()).toEqual([])
    expect(s.h.folderCounts()).toEqual({ byFolder: {}, none: 0 })
    expect(s.notifyChanged).toHaveBeenCalledTimes(8)
  })
  test('failed changes do not notify', () => {
    const s = setup()
    s.repo.makeSnippet.mockReturnValueOnce(null)
    s.repo.moveToFolder.mockReturnValueOnce(false)
    s.folders.create.mockReturnValueOnce({ ok: false, reason: 'duplicate' } as never)
    expect(s.h.makeSnippet(7, null)).toBeNull()
    expect(s.h.moveToFolder(7, null)).toBe(false)
    expect(s.h.createFolder('a', null)).toEqual({ ok: false, reason: 'duplicate' })
    expect(s.notifyChanged).not.toHaveBeenCalled()
  })
  test('bad ids from the renderer are ignored', () => {
    const s = setup()
    expect(s.h.makeSnippet(-1, null)).toBeNull()
    expect(s.h.makeSnippet(1.5, null)).toBeNull()
    expect(s.h.makeSnippet(7, 0)).toBeNull()
    expect(s.h.moveToFolder(0, null)).toBe(false)
    expect(s.h.moveToFolder(7, 'x' as unknown as number)).toBe(false)
    expect(s.h.createFolder(123 as unknown as string, null)).toEqual({ ok: false, reason: 'invalid' })
    expect(s.h.createFolder('a', -2)).toEqual({ ok: false, reason: 'invalid' })
    expect(s.h.renameFolder(1.5, 'a')).toEqual({ ok: false, reason: 'invalid' })
    expect(s.h.renameFolder(1, 5 as unknown as string)).toEqual({ ok: false, reason: 'invalid' })
    expect(s.h.deleteFolder(-1)).toBe(0)
    s.h.setItemPinned(-1, true)
    s.h.setItemPinned(7, 'y' as unknown as boolean)
    s.h.unsnippet(0)
    s.h.undoSnippet({ id: 7, wasPinned: 'yes' } as unknown as SnippetUndo)
    s.h.undoSnippet({ id: 7, wasPinned: true, lastUsedAt: NaN })
    s.h.undoSnippet(null as unknown as SnippetUndo)
    for (const fn of [s.repo.setPinned, s.repo.makeSnippet, s.repo.moveToFolder, s.repo.undoSnippet, s.repo.unsnippet, s.folders.create, s.folders.rename, s.folders.remove])
      expect(fn).not.toHaveBeenCalled()
    expect(s.notifyChanged).not.toHaveBeenCalled()
  })
  test('search drops an invalid folder filter', () => {
    const s = setup()
    const q = { text: '', tab: 'snippets' as const, limit: 10 }
    s.h.search({ ...q, folder: 'x' as never })
    expect(s.repo.search).toHaveBeenLastCalledWith(q)
    s.h.search({ ...q, folder: 1.5 as never })
    expect(s.repo.search).toHaveBeenLastCalledWith(q)
    s.h.search({ ...q, folder: 4 })
    expect(s.repo.search).toHaveBeenLastCalledWith({ ...q, folder: 4 })
    s.h.search({ ...q, folder: 'none' })
    expect(s.repo.search).toHaveBeenLastCalledWith({ ...q, folder: 'none' })
  })
})
