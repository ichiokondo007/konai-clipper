import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { flushSync } from 'react-dom'
import { cleanup, act, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

beforeEach(() => {
  items = [item(1), item(2, { text: 'A\tB\n1\t2', title: 'A B' }), item(3)]
  api = {
    search: vi.fn(async () => items),
    copyItem: vi.fn(async () => ({ ok: true })),
    copyText: vi.fn(async () => ({ ok: true })),
    deleteItem: vi.fn(async () => {}),
    restoreItem: vi.fn(async () => {}),
    hideWindow: vi.fn(),
    fileUrl: (p: string) => `url:${p}`,
    onShown: vi.fn(() => () => {}),
    onItemsChanged: vi.fn(() => () => {}),
    onThemeChanged: vi.fn(() => () => {}),
    isPinned: vi.fn(async () => false),
    setPinned: vi.fn(async (on: boolean) => on),
    resizeBy: vi.fn(async () => {}),
    countByCategory: vi.fn(async () => ({ all: 0, text: 0, cli: 0, url: 0, notion: 0, file: 0, folder: 0, image: 0, other: 0 })),
    updateUi: vi.fn(async () => {}),
    listFolders: vi.fn(async () => []),
    folderCounts: vi.fn(async () => ({ byFolder: {}, none: 0 })),
    getSettings: vi.fn(async () => ({ sidebarOpen: true })),
    onSettingsChanged: vi.fn(() => () => {}),
    onOpenSettings: vi.fn(() => () => {}),
    setItemPinned: vi.fn(async () => {})
  }
  vi.stubGlobal('clipper', api)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function cards(): Promise<HTMLElement[]> {
  render(<App />)
  return screen.findAllByTestId('card')
}
async function toGrid(): Promise<HTMLElement> {
  const search = screen.getByLabelText('検索')
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  await waitFor(() => expect(document.activeElement).not.toBe(search))
  return document.activeElement as HTMLElement
}
const menus = (): HTMLElement[] => screen.queryAllByRole('menu')
const entry = (name: string): HTMLElement => screen.getByRole('menuitem', { name: new RegExp(name) })
const disabled = (name: string): boolean => entry(name).getAttribute('aria-disabled') === 'true'

test('right-click selects the card and opens the menu', async () => {
  const cs = await cards()
  fireEvent.contextMenu(cs[1], { clientX: 40, clientY: 50 })
  expect(menus()).toHaveLength(1)
  expect(cs[1].className).toContain('ring-accent')
  expect(cs[0].className).not.toContain('ring-accent')
})

test('convert a TSV card to Markdown calls copyText with the formatted table', async () => {
  const cs = await cards()
  fireEvent.contextMenu(cs[1])
  fireEvent.click(entry('表に変換'))
  fireEvent.click(entry('Markdown 表'))
  await waitFor(() =>
    expect(api.copyText).toHaveBeenCalledWith('| A   | B   |\n| --- | --- |\n| 1   | 2   |')
  )
  expect(menus()).toHaveLength(0)
})

test('the source format is disabled, and non-table cards disable 表に変換', async () => {
  const cs = await cards()
  fireEvent.contextMenu(cs[1])
  fireEvent.click(entry('表に変換'))
  expect(disabled('TSV')).toBe(true)
  expect(disabled('CSV')).toBe(false)
  fireEvent.click(entry('CSV'))
  await waitFor(() => expect(api.copyText).toHaveBeenCalledWith('A,B\r\n1,2'))
  fireEvent.contextMenu(cs[0])
  expect(disabled('表に変換')).toBe(true)
  fireEvent.click(entry('表に変換'))
  expect(menus()).toHaveLength(1) // サブメニューは開かない
})

test('keyboard: Shift+F10 opens, arrows move, Enter runs, Escape closes without hiding the window', async () => {
  const cs = await cards()
  const grid = await toGrid()
  fireEvent.keyDown(grid, { key: 'ArrowRight' }) // 2 枚目（表）
  fireEvent.keyDown(grid, { key: 'F10', shiftKey: true })
  expect(menus()).toHaveLength(1)
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(menus()).toHaveLength(0)
  expect(api.hideWindow).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(grid)

  fireEvent.keyDown(grid, { key: 'ContextMenu' })
  fireEvent.keyDown(window, { key: 'ArrowDown' }) // コピー
  fireEvent.keyDown(window, { key: 'ArrowDown' }) // ピン止め
  fireEvent.keyDown(window, { key: 'ArrowDown' }) // 表に変換
  fireEvent.keyDown(window, { key: 'Enter' }) // サブメニューを開く
  expect(menus()).toHaveLength(2)
  fireEvent.keyDown(window, { key: 'ArrowDown' }) // TSV は飛ばして CSV → …
  fireEvent.keyDown(window, { key: 'Enter' })
  await waitFor(() => expect(api.copyText).toHaveBeenCalledTimes(1))
  expect(api.copyText.mock.calls[0][0]).toBe('A,B\r\n1,2')
  expect(cs).toHaveLength(3)
})

test('keys while the menu is open do not reach the grid', async () => {
  await cards()
  const grid = await toGrid()
  fireEvent.keyDown(grid, { key: 'F10', shiftKey: true })
  fireEvent.keyDown(grid, { key: 'Delete' })
  fireEvent.keyDown(grid, { key: ' ' })
  expect(api.deleteItem).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('right-click does nothing while the preview is open', async () => {
  const cs = await cards()
  const grid = await toGrid()
  fireEvent.keyDown(grid, { key: ' ' })
  fireEvent.contextMenu(cs[1])
  expect(menus()).toHaveLength(0)
})

test('failed conversion shows 表として読み取れませんでした and keeps the window', async () => {
  api.copyText.mockResolvedValue({ ok: false })
  const cs = await cards()
  fireEvent.contextMenu(cs[1])
  fireEvent.click(entry('表に変換'))
  fireEvent.click(entry('CSV'))
  expect(await screen.findByText('表として読み取れませんでした')).toBeTruthy()
  expect(api.hideWindow).not.toHaveBeenCalled()
})

test('Delete from the menu deletes and shows the undo toast', async () => {
  const cs = await cards()
  fireEvent.contextMenu(cs[2])
  fireEvent.click(entry('削除'))
  await waitFor(() => expect(api.deleteItem).toHaveBeenCalledWith(3))
  expect(await screen.findByText('元に戻す')).toBeTruthy()
})

test('clicking outside closes the menu', async () => {
  const cs = await cards()
  fireEvent.contextMenu(cs[0])
  fireEvent.mouseDown(document.body)
  expect(menus()).toHaveLength(0)
})

// 本物のキーイベントでは、メニューの再描画がグリッドのリスナーより先に走りうる。それを再現する。
function pressWithFlush(key: string, init: KeyboardEventInit = {}): void {
  const flush = (): void => flushSync(() => {})
  window.addEventListener('keydown', flush, true) // メニューのリスナーより後ろに登録される
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
  })
  window.removeEventListener('keydown', flush, true)
}

test('Escape on the menu closes it only, even if the update flushes before the grid listener', async () => {
  await cards()
  const grid = await toGrid()
  fireEvent.keyDown(grid, { key: 'F10', shiftKey: true })
  pressWithFlush('Escape')
  expect(menus()).toHaveLength(0)
  expect(api.hideWindow).not.toHaveBeenCalled()
})

test('Enter on コピー copies once and Delete deletes once', async () => {
  await cards()
  const grid = await toGrid()
  fireEvent.keyDown(grid, { key: 'F10', shiftKey: true })
  fireEvent.keyDown(window, { key: 'ArrowDown' }) // コピー
  pressWithFlush('Enter')
  expect(api.copyItem).toHaveBeenCalledTimes(1)

  fireEvent.keyDown(grid, { key: 'F10', shiftKey: true })
  fireEvent.keyDown(window, { key: 'ArrowUp' }) // 削除
  pressWithFlush('Enter')
  await waitFor(() => expect(api.deleteItem).toHaveBeenCalledTimes(1))
})

test('Alt+1, Tab and Space are swallowed while the menu is open', async () => {
  await cards()
  const grid = await toGrid()
  fireEvent.keyDown(grid, { key: 'F10', shiftKey: true })
  pressWithFlush('1', { altKey: true })
  pressWithFlush('Tab')
  pressWithFlush(' ')
  expect(api.copyItem).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(menus()).toHaveLength(1)
})

test('moving to another row closes the submenu after a short delay, unless the pointer enters it', async () => {
  const cs = await cards()
  fireEvent.contextMenu(cs[1])
  fireEvent.mouseEnter(entry('表に変換'))
  expect(menus()).toHaveLength(2)
  vi.useFakeTimers()
  try {
    fireEvent.mouseEnter(entry('削除'))
    expect(menus()).toHaveLength(2) // まだ閉じない
    act(() => void vi.advanceTimersByTime(200))
    expect(menus()).toHaveLength(1)

    fireEvent.mouseEnter(entry('表に変換'))
    fireEvent.mouseEnter(entry('削除'))
    fireEvent.mouseEnter(screen.getByRole('menu', { name: '変換先' }))
    act(() => void vi.advanceTimersByTime(200))
    expect(menus()).toHaveLength(2) // サブメニューに入ったので残る
  } finally {
    vi.useRealTimers()
  }
})

test('one card that throws while rendering does not blank the app', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  const bad = item(9, { title: 'bad-card' })
  Object.defineProperty(bad, 'text', { get() { throw new Error('boom') } })
  items = [item(1), bad, item(3)]
  render(<App />)
  expect(await screen.findByText('bad-card')).toBeTruthy()
  expect(screen.getAllByTestId('card')).toHaveLength(3)
  err.mockRestore()
})

test('a clipboard write failure shows コピーできませんでした', async () => {
  api.copyText.mockResolvedValue({ ok: false, reason: 'write' })
  const cs = await cards()
  fireEvent.contextMenu(cs[1])
  fireEvent.click(entry('表に変換'))
  fireEvent.click(entry('CSV'))
  expect(await screen.findByText('コピーできませんでした')).toBeTruthy()
  expect(screen.queryByText('表として読み取れませんでした')).toBeNull()
})

test('history menu shows ピン止め / ピンを外す and runs it with Enter', async () => {
  items = [item(1, { isPinned: true }), item(2), item(3)]
  await cards()
  const grid = await toGrid()
  fireEvent.keyDown(grid, { key: 'ArrowLeft' }) // 開いたときはピンしていない item-2 が選ばれている
  fireEvent.keyDown(grid, { key: 'F10', shiftKey: true })
  expect(entry('ピンを外す').textContent).toContain('Ctrl+P')
  fireEvent.keyDown(window, { key: 'ArrowDown' }) // コピー
  fireEvent.keyDown(window, { key: 'ArrowDown' }) // ピンを外す
  pressWithFlush('Enter')
  await waitFor(() => expect(api.setItemPinned).toHaveBeenCalledWith(1, false))
  expect(menus()).toHaveLength(0)

  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  fireEvent.keyDown(grid, { key: 'F10', shiftKey: true })
  fireEvent.click(entry('ピン止め'))
  await waitFor(() => expect(api.setItemPinned).toHaveBeenCalledWith(2, true))
  expect(api.copyItem).not.toHaveBeenCalled()
})

test('the snippets tab menu has no pin entry', async () => {
  await cards()
  fireEvent.click(screen.getByRole('tab', { name: 'スニペット' }))
  await waitFor(() => expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'snippets' })))
  fireEvent.contextMenu(screen.getAllByTestId('card')[0])
  expect(menus()).toHaveLength(1)
  expect(screen.queryByRole('menuitem', { name: /ピン/ })).toBeNull()
})

test('keyboard: スニペットに登録… sits just above 削除 and Enter opens the picker', async () => {
  await cards()
  const grid = await toGrid()
  fireEvent.keyDown(grid, { key: 'F10', shiftKey: true })
  fireEvent.keyDown(window, { key: 'ArrowUp' }) // 削除
  fireEvent.keyDown(window, { key: 'ArrowUp' }) // スニペットに登録…
  expect(entry('スニペットに登録…').getAttribute('data-active')).toBe('true')
  pressWithFlush('Enter')
  expect(menus()).toHaveLength(0)
  expect(screen.getByRole('dialog', { name: 'スニペットに登録' })).toBeTruthy()
  expect(api.deleteItem).not.toHaveBeenCalled()
})
