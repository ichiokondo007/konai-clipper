import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Item } from '@shared/types'
import App from '../../src/renderer/App'

function item(id: number, over: Partial<Item> = {}): Item {
  return {
    id, kind: 'text', category: 'text', title: `item-${id}`, text: `item-${id}`, html: null, rtf: null, lang: null,
    imagePath: null, thumbPath: null, width: null, height: null, filePaths: null, filesMissing: false,
    contentHash: `h${id}`, createdAt: Date.now(), lastUsedAt: Date.now(), isSnippet: false, isPinned: false, folderId: null,
    ...over
  }
}

let items: Item[]
let api: Record<string, any>
let shown: () => void
let notify: () => void

beforeEach(() => {
  items = [item(1), item(2), item(3)]
  shown = () => {}
  const listeners = new Set<() => void>()
  notify = () => listeners.forEach((cb) => cb())
  api = {
    search: vi.fn(async () => items),
    copyItem: vi.fn(async () => ({ ok: true })),
    deleteItem: vi.fn(async () => {}),
    restoreItem: vi.fn(async () => {}),
    hideWindow: vi.fn(),
    fileUrl: (p: string) => `url:${p}`,
    onShown: vi.fn((cb: () => void) => {
      shown = cb
      return () => {}
    }),
    onItemsChanged: vi.fn((cb: () => void) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    }),
    onThemeChanged: vi.fn(() => () => {}),
    isPinned: vi.fn(async () => false),
    setPinned: vi.fn(async (on: boolean) => on),
    resizeBy: vi.fn(async () => {}),
    countByCategory: vi.fn(async () => ({ all: 0, text: 0, cli: 0, url: 0, notion: 0, file: 0, folder: 0, image: 0, other: 0 })),
    updateUi: vi.fn(async () => {}),
    listFolders: vi.fn(async () => []),
    folderCounts: vi.fn(async () => ({ byFolder: {}, none: 0 })),
    getSettings: vi.fn(async () => ({ sidebarOpen: true, infoOpen: true })),
    setItemPinned: vi.fn(async () => {}),
    createFolder: vi.fn(async (name: string, parentId: number | null) => ({ ok: true, folder: { id: 9, parentId, name } })),
    renameFolder: vi.fn(async (id: number, name: string) => ({ ok: true, folder: { id, parentId: null, name } })),
    deleteFolder: vi.fn(async () => 0)
  }
  vi.stubGlobal('clipper', api)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function setup(): Promise<HTMLInputElement> {
  render(<App />)
  await screen.findAllByTestId('card')
  return screen.getByLabelText('検索') as HTMLInputElement
}

async function toGrid(search: HTMLInputElement): Promise<HTMLElement> {
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  await waitFor(() => expect(document.activeElement).not.toBe(search))
  return document.activeElement as HTMLElement
}

function selectedCardTitle(): string | undefined {
  const card = screen.getAllByTestId('card').find((c) => c.className.includes('ring-accent'))
  return card?.querySelector('.font-semibold.text-text')?.textContent ?? undefined
}

const tab = (name: string): HTMLElement => screen.getByRole('tab', { name })

test('on show, history tab and the newest unpinned item are selected; Enter copies it', async () => {
  items = [item(1, { isPinned: true }), item(2), item(3)]
  const search = await setup()
  fireEvent.click(tab('スニペット'))
  await waitFor(() => expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'snippets' })))
  act(() => shown())
  await waitFor(() => expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'history' })))
  expect(tab('履歴').getAttribute('aria-selected')).toBe('true')
  await waitFor(() => expect(selectedCardTitle()).toBe('item-2'))
  expect(document.activeElement).toBe(search)
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(2)
})

test('on show with everything pinned, the first item is selected', async () => {
  items = [item(1, { isPinned: true }), item(2, { isPinned: true })]
  const search = await setup()
  act(() => shown())
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(1)
})

test('a reload right after showing picks the newest unpinned item again', async () => {
  items = [item(1, { isPinned: true }), item(2), item(3)]
  const search = await setup()
  act(() => shown())
  await waitFor(() => expect(selectedCardTitle()).toBe('item-2'))
  items = [item(1, { isPinned: true }), item(4, { isPinned: true }), item(5), item(2), item(3)]
  act(() => notify())
  await waitFor(() => expect(screen.getAllByTestId('card')).toHaveLength(5))
  await waitFor(() => expect(selectedCardTitle()).toBe('item-5'))
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(5)
})

test('Ctrl+P pins the selected item and the selection follows it to the top', async () => {
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  expect(selectedCardTitle()).toBe('item-2')
  fireEvent.keyDown(grid, { key: 'p', ctrlKey: true })
  expect(api.setItemPinned).toHaveBeenCalledWith(2, true)
  items = [item(2, { isPinned: true }), item(1), item(3)]
  act(() => notify())
  await waitFor(() => expect(screen.getAllByTestId('card')[0].textContent).toContain('item-2'))
  await waitFor(() => expect(selectedCardTitle()).toBe('item-2'))
  fireEvent.keyDown(grid, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(2)
})

test('the card star unpins and the selection follows the item down', async () => {
  items = [item(1, { isPinned: true }), item(2), item(3)]
  await setup()
  fireEvent.click(screen.getAllByTestId('card')[0]) // item-1 を選ぶ
  fireEvent.click(screen.getByRole('button', { name: 'ピンを外す' }))
  expect(api.setItemPinned).toHaveBeenCalledWith(1, false)
  items = [item(2), item(1), item(3)]
  act(() => notify())
  await waitFor(() => expect(screen.getAllByTestId('card')[1].textContent).toContain('item-1'))
  await waitFor(() => expect(selectedCardTitle()).toBe('item-1'))
})

test('the star is shown only in the history tab', async () => {
  await setup()
  expect(screen.getAllByRole('button', { name: 'ピン止め' })).toHaveLength(3)
  fireEvent.click(tab('スニペット'))
  await waitFor(() => expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'snippets' })))
  expect(screen.queryAllByRole('button', { name: /ピン/ })).toHaveLength(0)
})

test('Ctrl+P does nothing in the snippets tab, in the preview, or with the menu open', async () => {
  const search = await setup()
  fireEvent.keyDown(search, { key: 'Tab' })
  await waitFor(() => expect(tab('スニペット').getAttribute('aria-selected')).toBe('true'))
  fireEvent.keyDown(search, { key: 'p', ctrlKey: true })
  fireEvent.keyDown(search, { key: 'Tab' })
  await waitFor(() => expect(tab('履歴').getAttribute('aria-selected')).toBe('true'))

  const grid = await toGrid(search)
  fireEvent.keyDown(grid, { key: ' ' })
  expect(screen.queryByRole('dialog')).not.toBeNull()
  fireEvent.keyDown(grid, { key: 'p', ctrlKey: true })
  fireEvent.keyDown(grid, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()

  fireEvent.keyDown(grid, { key: 'F10', shiftKey: true })
  expect(screen.queryAllByRole('menu')).toHaveLength(1)
  fireEvent.keyDown(grid, { key: 'p', ctrlKey: true })
  expect(api.setItemPinned).not.toHaveBeenCalled()
})

const DEV = { id: 1, parentId: null, name: 'Dev' }
const SQL = { id: 2, parentId: 1, name: 'SQL' }
const folderRow = (name: string): HTMLElement => screen.getByRole('button', { name: new RegExp(`^${name}`) })

function withFolders(): void {
  api.listFolders = vi.fn(async () => [DEV, SQL])
  api.folderCounts = vi.fn(async () => ({ byFolder: { 1: 2, 2: 5 }, none: 1 }))
}

test('choosing a folder switches to snippets and filters; switching to history clears it', async () => {
  withFolders()
  const search = await setup()
  fireEvent.click(await screen.findByRole('button', { name: /^Dev/ }))
  await waitFor(() => expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'snippets', folder: 1 })))
  expect(tab('スニペット').getAttribute('aria-selected')).toBe('true')
  expect(folderRow('Dev').getAttribute('aria-current')).toBe('true')
  fireEvent.click(folderRow('区分なし'))
  await waitFor(() => expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'snippets', folder: 'none' })))
  fireEvent.keyDown(search, { key: 'Tab' })
  await waitFor(() => expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'history' })))
  expect(api.search.mock.lastCall[0]).not.toHaveProperty('folder')
  fireEvent.keyDown(search, { key: 'Tab' })
  await waitFor(() => expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'snippets' })))
  expect(api.search.mock.lastCall[0]).not.toHaveProperty('folder')
  expect(folderRow('区分なし').getAttribute('aria-current')).toBeNull()
})

test('clicking the selected folder again clears the filter but stays in snippets', async () => {
  withFolders()
  await setup()
  fireEvent.click(await screen.findByRole('button', { name: /^SQL/ }))
  await waitFor(() => expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'snippets', folder: 2 })))
  fireEvent.click(folderRow('SQL'))
  await waitFor(() => expect(api.search.mock.lastCall[0]).not.toHaveProperty('folder'))
  expect(tab('スニペット').getAttribute('aria-selected')).toBe('true')
})

test('reopening the window clears the folder filter and closes a dialog', async () => {
  withFolders()
  await setup()
  fireEvent.click(await screen.findByRole('button', { name: /^Dev/ }))
  await waitFor(() => expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ folder: 1 })))
  fireEvent.click(screen.getByRole('button', { name: '区分を作成' }))
  await screen.findByRole('dialog')
  act(() => shown())
  await waitFor(() => expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'history' })))
  expect(api.search.mock.lastCall[0]).not.toHaveProperty('folder')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(folderRow('Dev').getAttribute('aria-current')).toBeNull()
})

test('an empty folder says so', async () => {
  withFolders()
  await setup()
  api.search.mockImplementation(async () => [])
  fireEvent.click(await screen.findByRole('button', { name: /^SQL/ }))
  expect(await screen.findByText('この区分にスニペットはありません')).toBeTruthy()
})

test('deleting a folder asks first with the snippet count, then calls deleteFolder', async () => {
  withFolders()
  await setup()
  fireEvent.click(await screen.findByRole('button', { name: /^SQL/ }))
  await waitFor(() => expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ folder: 2 })))
  fireEvent.contextMenu(folderRow('Dev'))
  fireEvent.click(screen.getByRole('menuitem', { name: '削除' }))
  expect(screen.getByText('区分『Dev』と中の区分を削除します。中のスニペット 7 件は『区分なし』に移ります')).toBeTruthy()
  expect(api.deleteFolder).not.toHaveBeenCalled()
  const before = api.listFolders.mock.calls.length
  api.listFolders.mockResolvedValue([])
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '削除' }))
  await waitFor(() => expect(api.deleteFolder).toHaveBeenCalledWith(1))
  expect(screen.queryByRole('dialog')).toBeNull()
  // 削除した区分（の子）を選んでいたので絞り込みは解除される
  await waitFor(() => expect(api.search.mock.lastCall[0]).not.toHaveProperty('folder'))
  await waitFor(() => expect(api.listFolders.mock.calls.length).toBeGreaterThan(before))
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Dev/ })).toBeNull())
})

test('deleting an empty folder omits the snippet sentence; cancel keeps it', async () => {
  api.listFolders = vi.fn(async () => [DEV])
  await setup()
  fireEvent.contextMenu(await screen.findByRole('button', { name: /^Dev/ }))
  fireEvent.click(screen.getByRole('menuitem', { name: '削除' }))
  expect(screen.getByRole('dialog').textContent).toContain('区分『Dev』と中の区分を削除します')
  expect(screen.getByRole('dialog').textContent).not.toContain('区分なし')
  fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.deleteFolder).not.toHaveBeenCalled()
})

test('rename and create-inside go through the name dialog', async () => {
  withFolders()
  await setup()
  fireEvent.contextMenu(await screen.findByRole('button', { name: /^SQL/ }))
  fireEvent.click(screen.getByRole('menuitem', { name: '名前を変更' }))
  const input = screen.getByRole('textbox', { name: '区分の名前' }) as HTMLInputElement
  expect(input.value).toBe('SQL')
  fireEvent.change(input, { target: { value: 'Postgres' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(api.renameFolder).toHaveBeenCalledWith(2, 'Postgres'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  fireEvent.contextMenu(folderRow('Dev'))
  fireEvent.click(screen.getByRole('menuitem', { name: '中に区分を作成' }))
  const input2 = screen.getByRole('textbox', { name: '区分の名前' })
  fireEvent.change(input2, { target: { value: 'Shell' } })
  fireEvent.keyDown(input2, { key: 'Enter' })
  await waitFor(() => expect(api.createFolder).toHaveBeenCalledWith('Shell', 1))
})

test('depth errors from the API are shown in the dialog', async () => {
  withFolders()
  api.createFolder.mockResolvedValue({ ok: false, reason: 'depth' })
  await setup()
  fireEvent.contextMenu(await screen.findByRole('button', { name: /^SQL/ }))
  fireEvent.click(screen.getByRole('menuitem', { name: '中に区分を作成' }))
  const input = screen.getByRole('textbox', { name: '区分の名前' })
  fireEvent.change(input, { target: { value: 'X' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByText('区分は 3 段までです')).toBeTruthy()
})
