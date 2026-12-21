import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Category, CategoryCounts, Item } from '@shared/types'
import App from '../../src/renderer/App'

function item(id: number, category: Category): Item {
  return {
    id, kind: 'text', category, title: `item-${id}`, text: `item-${id}`, html: null, rtf: null, lang: null,
    imagePath: null, thumbPath: null, width: null, height: null, filePaths: null, filesMissing: false,
    contentHash: `h${id}`, createdAt: Date.now(), lastUsedAt: Date.now(), isSnippet: false, isPinned: false, folderId: null
  }
}

let all: Item[]
let api: Record<string, any>

const countsOf = (): CategoryCounts => {
  const c = { all: all.length, text: 0, cli: 0, url: 0, notion: 0, file: 0, folder: 0, image: 0, other: 0 }
  for (const i of all) c[i.category]++
  return c
}

beforeEach(() => {
  all = [item(1, 'text'), item(2, 'text'), item(3, 'cli')]
  api = {
    search: vi.fn(async (q: { category?: Category }) => all.filter((i) => !q.category || i.category === q.category)),
    countByCategory: vi.fn(async () => countsOf()),
    updateUi: vi.fn(async () => {}),
    listFolders: vi.fn(async () => []),
    folderCounts: vi.fn(async () => ({ byFolder: {}, none: 0 })),
    getSettings: vi.fn(async () => ({ sidebarOpen: true })),
    onSettingsChanged: vi.fn(() => () => {}),
    onOpenSettings: vi.fn(() => () => {}),
    copyItem: vi.fn(async () => ({ ok: true })),
    deleteItem: vi.fn(async (id: number) => {
      all = all.filter((i) => i.id !== id)
    }),
    restoreItem: vi.fn(async () => {}),
    hideWindow: vi.fn(),
    fileUrl: (p: string) => p,
    onShown: vi.fn(() => () => {}),
    onItemsChanged: vi.fn(() => () => {}),
    onThemeChanged: vi.fn(() => () => {}),
    isPinned: vi.fn(async () => false),
    setPinned: vi.fn(async (on: boolean) => on),
    resizeBy: vi.fn(async () => {})
  }
  vi.stubGlobal('clipper', api)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const rowText = (name: string): string => screen.getByRole('button', { name: new RegExp(`^${name}`) }).textContent ?? ''

test('shows all categories with counts, zero counts included', async () => {
  render(<App />)
  await waitFor(() => expect(rowText('すべて')).toBe('すべて3'))
  expect(rowText('CLI')).toBe('CLI1')
  expect(rowText('フォルダ')).toBe('フォルダ0')
})

const isSelected = (text: string): boolean =>
  screen.getAllByText(text)[0].closest('[class*="ring-1"]') !== null

test('clicking a category searches with it and resets selection', async () => {
  render(<App />)
  await screen.findAllByText('item-1')
  const search = screen.getByLabelText('検索')
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  await waitFor(() => expect(document.activeElement).not.toBe(search))
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
  expect(isSelected('item-2')).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: /^CLI/ }))
  await waitFor(() => expect(api.search).toHaveBeenCalledWith(expect.objectContaining({ category: 'cli' })))
  await screen.findAllByText('item-3')
  expect(screen.queryByText('item-1')).toBeNull()
  expect(screen.getByRole('button', { name: /^CLI/ }).getAttribute('aria-current')).toBe('true')
  expect(isSelected('item-3')).toBe(true)
})

test('category filter is kept when switching tabs', async () => {
  render(<App />)
  await screen.findAllByText('item-1')
  fireEvent.click(screen.getByRole('button', { name: /^CLI/ }))
  await screen.findAllByText('item-3')
  fireEvent.keyDown(screen.getByLabelText('検索'), { key: 'Tab' })
  await waitFor(() =>
    expect(api.search).toHaveBeenCalledWith(expect.objectContaining({ tab: 'snippets', category: 'cli' }))
  )
})

test('reopening the window (onShown) resets the category to all', async () => {
  let shown!: () => void
  api.onShown = vi.fn((cb: () => void) => {
    shown = cb
    return () => {}
  })
  render(<App />)
  await screen.findAllByText('item-1')
  fireEvent.click(screen.getByRole('button', { name: /^CLI/ }))
  await screen.findAllByText('item-3')
  expect(screen.queryByText('item-1')).toBeNull()
  api.search.mockClear()
  act(() => shown())
  await screen.findAllByText('item-1')
  expect(api.search.mock.lastCall[0]).not.toHaveProperty('category')
  expect(screen.getByRole('button', { name: /^すべて/ }).getAttribute('aria-current')).toBe('true')
})

test('Ctrl+B collapses and persists; works while the search box is focused', async () => {
  render(<App />)
  await screen.findAllByText('item-1')
  const search = screen.getByLabelText('検索')
  search.focus()
  fireEvent.keyDown(search, { key: 'b', ctrlKey: true })
  expect(api.updateUi).toHaveBeenCalledWith({ sidebarOpen: false })
  expect(api.updateUi).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('種別')).toBeNull()
  expect(screen.getByRole('button', { name: 'CLI 1' }).textContent).toBe('')
  fireEvent.keyDown(search, { key: 'b', ctrlKey: true })
  expect(api.updateUi).toHaveBeenLastCalledWith({ sidebarOpen: true })
})

test('starts collapsed when settings say so', async () => {
  api.getSettings = vi.fn(async () => ({ sidebarOpen: false }))
  render(<App />)
  await screen.findByRole('button', { name: 'CLI 1' })
  expect(screen.queryByText('種別')).toBeNull()
})

test('deleting the last card of the selected category shows the empty message and updates counts', async () => {
  render(<App />)
  await screen.findAllByText('item-1')
  fireEvent.click(screen.getByRole('button', { name: /^CLI/ }))
  await screen.findAllByText('item-3')
  const before = api.countByCategory.mock.calls.length
  fireEvent.keyDown(screen.getByLabelText('検索'), { key: 'ArrowDown' })
  await waitFor(() => expect(document.activeElement).not.toBe(screen.getByLabelText('検索')))
  fireEvent.keyDown(document.activeElement!, { key: 'Delete' })
  await screen.findByText('この種別はありません')
  await waitFor(() => expect(api.countByCategory.mock.calls.length).toBeGreaterThan(before))
  await waitFor(() => expect(rowText('CLI')).toBe('CLI0'))
})

test('a query matching nothing in a category says not found, not the category message', async () => {
  render(<App />)
  await screen.findAllByText('item-1')
  fireEvent.click(screen.getByRole('button', { name: /^CLI/ }))
  await screen.findAllByText('item-3')
  api.search.mockImplementation(async () => [])
  fireEvent.change(screen.getByLabelText('検索'), { target: { value: 'zzz' } })
  await screen.findByText('見つかりませんでした')
  expect(screen.queryByText('この種別はありません')).toBeNull()
})

test('a late getSettings result does not override an earlier toggle', async () => {
  let resolve!: (v: { sidebarOpen: boolean }) => void
  api.getSettings = vi.fn(() => new Promise((r) => (resolve = r)))
  render(<App />)
  await screen.findAllByText('item-1')
  fireEvent.keyDown(screen.getByLabelText('検索'), { key: 'b', ctrlKey: true })
  resolve({ sidebarOpen: true })
  await Promise.resolve()
  await Promise.resolve()
  expect(screen.queryByText('種別')).toBeNull()
})

const DEV = { id: 1, parentId: null, name: 'Dev' }
const SQL = { id: 2, parentId: 1, name: 'SQL' }
const DEEP = { id: 3, parentId: 2, name: 'Deep' }

test('folder section shows 区分なし and the tree with subtree counts', async () => {
  api.listFolders = vi.fn(async () => [SQL, DEV])
  api.folderCounts = vi.fn(async () => ({ byFolder: { 1: 2, 2: 5 }, none: 1 }))
  render(<App />)
  await screen.findAllByText('item-1')
  expect(screen.getByText('区分')).toBeTruthy()
  await waitFor(() => expect(rowText('Dev')).toBe('Dev7'))
  expect(rowText('SQL')).toBe('SQL5')
  expect(rowText('区分なし')).toBe('区分なし1')
  // 子のある行は開閉できる（初期は開）。1 段ごとに 12px 字下げ
  const sqlRow = screen.getByRole('button', { name: /^SQL/ })
  const devRow = screen.getByRole('button', { name: /^Dev/ })
  expect(parseInt(sqlRow.style.paddingLeft) - parseInt(devRow.style.paddingLeft)).toBe(12)
  fireEvent.click(screen.getByRole('button', { name: '「Dev」を閉じる' }))
  expect(screen.queryByRole('button', { name: /^SQL/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '「Dev」を開く' }))
  expect(screen.getByRole('button', { name: /^SQL/ })).toBeTruthy()
})

test('depth-3 folder has no 中に区分を作成 in its menu', async () => {
  api.listFolders = vi.fn(async () => [DEV, SQL, DEEP])
  render(<App />)
  await screen.findByRole('button', { name: /^Deep/ })
  fireEvent.contextMenu(screen.getByRole('button', { name: /^Deep/ }))
  const menu = screen.getByRole('menu', { name: '区分のメニュー' })
  expect([...menu.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent)).toEqual(['名前を変更', '削除'])
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  expect(screen.queryByRole('menu')).toBeNull()
  fireEvent.contextMenu(screen.getByRole('button', { name: /^SQL/ }))
  expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['中に区分を作成', '名前を変更', '削除'])
})

test('the folder menu keeps keys away from the grid', async () => {
  api.listFolders = vi.fn(async () => [DEV])
  render(<App />)
  await screen.findByRole('button', { name: /^Dev/ })
  fireEvent.contextMenu(screen.getByRole('button', { name: /^Dev/ }))
  fireEvent.keyDown(document.body, { key: 'Delete' })
  fireEvent.keyDown(document.body, { key: 'Enter' })
  expect(api.deleteItem).not.toHaveBeenCalled()
  expect(api.copyItem).not.toHaveBeenCalled()
})

test('the folder section is hidden in the collapsed rail', async () => {
  api.getSettings = vi.fn(async () => ({ sidebarOpen: false }))
  api.listFolders = vi.fn(async () => [DEV])
  render(<App />)
  await screen.findByRole('button', { name: 'CLI 1' })
  await waitFor(() => expect(api.listFolders).toHaveBeenCalled())
  expect(screen.queryByText('区分')).toBeNull()
  expect(screen.queryByRole('button', { name: /^Dev/ })).toBeNull()
  expect(screen.queryByRole('button', { name: '区分を作成' })).toBeNull()
})
