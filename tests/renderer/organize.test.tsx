import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
  notify = () => {}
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
      notify = cb
      return () => {}
    }),
    onThemeChanged: vi.fn(() => () => {}),
    isPinned: vi.fn(async () => false),
    setPinned: vi.fn(async (on: boolean) => on),
    resizeBy: vi.fn(async () => {}),
    countByCategory: vi.fn(async () => ({ all: 0, text: 0, cli: 0, url: 0, notion: 0, file: 0, folder: 0, image: 0, other: 0 })),
    updateUi: vi.fn(async () => {}),
    getSettings: vi.fn(async () => ({ sidebarOpen: true, infoOpen: true })),
    setItemPinned: vi.fn(async () => {})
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
