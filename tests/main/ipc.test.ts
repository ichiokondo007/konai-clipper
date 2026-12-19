import { describe, test, expect, vi } from 'vitest'
import type { Item } from '../../src/shared/types'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
const { createHandlers } = await import('../../src/main/ipc')

const item = { id: 7, contentHash: 'hash7' } as Item

function setup(found: Item | null = item) {
  const calls: string[] = []
  const repo = {
    search: vi.fn(() => [item]),
    get: vi.fn(() => found),
    markUsed: vi.fn((id: number) => void calls.push(`markUsed:${id}`)),
    softDelete: vi.fn(),
    restore: vi.fn()
  }
  const watcher = { expectSelfWrite: vi.fn((h?: string) => void calls.push(`expect:${h}`)) }
  const writeItem = vi.fn(async (i: Item) => {
    calls.push(`write:${i.id}`)
    return true
  })
  const hideWindow = vi.fn(() => void calls.push('hide'))
  const notifyChanged = vi.fn(() => void calls.push('changed'))
  const getSettings = vi.fn()
  const h = createHandlers({ repo, watcher, writeItem, hideWindow, notifyChanged, getSettings })
  return { h, calls, repo, writeItem }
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
  test('delete / restore / search delegate to repo', () => {
    const { h, repo } = setup()
    h.delete(3)
    h.restore(3)
    expect(h.search({ text: 'a', tab: 'history', limit: 5 })).toEqual([item])
    expect(repo.softDelete).toHaveBeenCalledWith(3)
    expect(repo.restore).toHaveBeenCalledWith(3)
  })
})
