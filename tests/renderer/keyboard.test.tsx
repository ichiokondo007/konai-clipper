import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { Item } from '@shared/types'
import App from '../../src/renderer/App'
import { TOAST_MS } from '../../src/renderer/components/Toast'
import { useKeyboard, type KeyboardActions } from '../../src/renderer/hooks/useKeyboard'

function item(id: number): Item {
  return {
    id, kind: 'text', category: 'text', title: `item-${id}`, text: `item-${id}`, html: null, rtf: null, lang: null,
    imagePath: null, thumbPath: null, width: null, height: null, filePaths: null, filesMissing: false,
    contentHash: `h${id}`, createdAt: Date.now(), lastUsedAt: Date.now(), isSnippet: false, isPinned: false, folderId: null
  }
}

let items: Item[]
let shown: () => void
let openSettings: () => void
let api: Record<string, any> & { search: ReturnType<typeof vi.fn> }

beforeEach(() => {
  items = [1, 2, 3, 4, 5].map(item)
  api = {
    search: vi.fn(async () => items),
    copyItem: vi.fn(async () => ({ ok: true })),
    deleteItem: vi.fn(async (id: number) => {
      items = items.filter((i) => i.id !== id)
    }),
    restoreItem: vi.fn(async () => {}),
    hideWindow: vi.fn(),
    fileUrl: (p: string) => p,
    onShown: vi.fn((cb: () => void) => {
      shown = cb
      return () => {}
    }),
    onItemsChanged: vi.fn(() => () => {}),
    onThemeChanged: vi.fn(() => () => {}),
    isPinned: vi.fn(async () => false),
    setPinned: vi.fn(async (on: boolean) => on),
    resizeBy: vi.fn(async () => {}),
    countByCategory: vi.fn(async () => ({ all: 0, text: 0, cli: 0, url: 0, notion: 0, file: 0, folder: 0, image: 0, other: 0 })),
    updateUi: vi.fn(async () => {}),
    listFolders: vi.fn(async () => []),
    folderCounts: vi.fn(async () => ({ byFolder: {}, none: 0 })),
    getSettings: vi.fn(async () => ({ sidebarOpen: true, hotkeyNoticeShown: true })),
    setItemPinned: vi.fn(async () => {}),
    onSettingsChanged: vi.fn(() => () => {}),
    onOpenSettings: vi.fn((cb: () => void) => {
      openSettings = cb
      return () => {}
    }),
    updateSettings: vi.fn(async () => ({})),
    hotkeyStatus: vi.fn(async () => ({ env: 'native', mode: 'double-shift', accelerator: null, ok: true, command: 'x' })),
    setRecording: vi.fn(async () => {}),
    historyCount: vi.fn(async () => 0),
    clearPreview: vi.fn(async () => ({ count: 0, samples: [] })),
    retentionPreview: vi.fn(async () => 0)
  }
  vi.stubGlobal('clipper', api)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function setup(): Promise<HTMLInputElement> {
  render(<App />)
  await screen.findByText('item-1')
  return screen.getByLabelText('検索') as HTMLInputElement
}

async function toGrid(search: HTMLInputElement): Promise<void> {
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  await waitFor(() => expect(document.activeElement).not.toBe(search))
}

test('Enter copies the selected item', async () => {
  const search = await setup()
  await toGrid(search)
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
  fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(2)
})

test('Enter in the search box copies the selected (first) item', async () => {
  const search = await setup()
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(1)
})

test('Alt+3 copies the third item', async () => {
  const search = await setup()
  await toGrid(search)
  fireEvent.keyDown(document.activeElement!, { key: '3', altKey: true })
  expect(api.copyItem).toHaveBeenCalledWith(3)
})

test('hjkl move selection in the grid', async () => {
  const search = await setup()
  await toGrid(search)
  fireEvent.keyDown(document.activeElement!, { key: 'l' })
  fireEvent.keyDown(document.activeElement!, { key: 'l' })
  fireEvent.keyDown(document.activeElement!, { key: 'h' })
  fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(2)
})

test('Delete deletes, selection stays at same index, and toast undo restores', async () => {
  const search = await setup()
  await toGrid(search)
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
  fireEvent.keyDown(document.activeElement!, { key: 'Delete' })
  expect(api.deleteItem).toHaveBeenCalledWith(2)
  await screen.findByText('削除しました')
  await waitFor(() => expect(screen.queryByText('item-2')).toBeNull())
  fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(3)
  fireEvent.click(screen.getByText('元に戻す'))
  expect(api.restoreItem).toHaveBeenCalledWith(2)
  await waitFor(() => expect(screen.queryByText('削除しました')).toBeNull())
})

test('toast disappears after 5 seconds', async () => {
  const search = await setup()
  await toGrid(search)
  // トーストのタイマーは表示後の effect で張られる。偽タイマーに切り替えてから削除し、
  // act で Promise と effect を確定させたあとに時間を進める（実時間には依存しない）。
  vi.useFakeTimers()
  fireEvent.keyDown(document.activeElement!, { key: 'Delete' })
  await act(async () => {})
  expect(screen.getByText('削除しました')).toBeTruthy()
  act(() => {
    vi.advanceTimersByTime(TOAST_MS + 100)
  })
  expect(screen.queryByText('削除しました')).toBeNull()
})

test('typing j in search box does not move selection', async () => {
  const search = await setup()
  fireEvent.keyDown(search, { key: 'j' })
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(1)
})

test('ArrowDown from search focuses the grid', async () => {
  const search = await setup()
  await toGrid(search)
  expect(document.activeElement).not.toBe(document.body)
})

test('slash from the grid focuses search', async () => {
  const search = await setup()
  await toGrid(search)
  fireEvent.keyDown(document.activeElement!, { key: '/' })
  expect(document.activeElement).toBe(search)
})

test('Escape in empty search hides window; with text it clears first', async () => {
  const search = await setup()
  fireEvent.change(search, { target: { value: 'abc' } })
  fireEvent.keyDown(search, { key: 'Escape' })
  expect(search.value).toBe('')
  expect(api.hideWindow).not.toHaveBeenCalled()
  fireEvent.keyDown(search, { key: 'Escape' })
  expect(api.hideWindow).toHaveBeenCalledTimes(1)
})

test('Escape in grid hides window', async () => {
  const search = await setup()
  await toGrid(search)
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  expect(api.hideWindow).toHaveBeenCalledTimes(1)
})

test('Tab switches tabs', async () => {
  const search = await setup()
  fireEvent.keyDown(search, { key: 'Tab' })
  expect(screen.getByRole('tab', { name: 'スニペット' }).getAttribute('aria-selected')).toBe('true')
})

test('onShown resets query, focus and selection', async () => {
  const search = await setup()
  fireEvent.change(search, { target: { value: 'x' } })
  await toGrid(search)
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
  act(() => shown())
  expect(search.value).toBe('')
  expect(document.activeElement).toBe(search)
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(1)
})

test('a failed search keeps previous items', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  await setup()
  api.search.mockRejectedValueOnce(new Error('boom'))
  act(() => shown())
  fireEvent.change(screen.getByLabelText('検索'), { target: { value: 'z' } })
  await waitFor(() => expect(err).toHaveBeenCalled())
  expect(screen.getByText('item-1')).toBeTruthy()
  err.mockRestore()
})

test('Enter and Escape during IME composition are ignored', async () => {
  const search = await setup()
  fireEvent.change(search, { target: { value: 'にほん' } })
  fireEvent.keyDown(search, { key: 'Enter', isComposing: true })
  expect(api.copyItem).not.toHaveBeenCalled()
  fireEvent.keyDown(search, { key: 'Escape', isComposing: true })
  fireEvent.keyDown(search, { key: 'Escape', keyCode: 229 })
  expect(search.value).toBe('にほん')
  expect(api.hideWindow).not.toHaveBeenCalled()
})

test('a rejecting deleteItem shows no toast and does not crash', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  const search = await setup()
  await toGrid(search)
  api.deleteItem.mockRejectedValueOnce(new Error('boom'))
  fireEvent.keyDown(document.activeElement!, { key: 'Delete' })
  await waitFor(() => expect(err).toHaveBeenCalled())
  expect(screen.queryByText('削除しました')).toBeNull()
  expect(screen.getByText('item-1')).toBeTruthy()
  err.mockRestore()
})

test('a rejecting copyItem is caught', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  const search = await setup()
  api.copyItem.mockRejectedValueOnce(new Error('boom'))
  fireEvent.keyDown(search, { key: 'Enter' })
  await waitFor(() => expect(err).toHaveBeenCalled())
  err.mockRestore()
})

test('Delete auto-repeat is ignored', async () => {
  const search = await setup()
  await toGrid(search)
  fireEvent.keyDown(document.activeElement!, { key: 'Delete', repeat: true })
  expect(api.deleteItem).not.toHaveBeenCalled()
})

test('a newer delete replaces the toast and undo restores the latest id', async () => {
  const search = await setup()
  await toGrid(search)
  fireEvent.keyDown(document.activeElement!, { key: 'Delete' })
  await waitFor(() => expect(screen.queryByText('item-1')).toBeNull())
  fireEvent.keyDown(document.activeElement!, { key: 'Delete' })
  await waitFor(() => expect(screen.queryByText('item-2')).toBeNull())
  expect(screen.getAllByText('削除しました')).toHaveLength(1)
  fireEvent.click(screen.getByText('元に戻す'))
  expect(api.restoreItem).toHaveBeenCalledTimes(1)
  expect(api.restoreItem).toHaveBeenCalledWith(2)
})

test('a copy that wrote nothing shows the "source data not found" toast without undo', async () => {
  api.copyItem.mockResolvedValueOnce({ ok: false })
  const search = await setup()
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(await screen.findByText('元のデータが見つかりません')).toBeTruthy()
  expect(screen.queryByText('元に戻す')).toBeNull()
})

test('a successful copy shows no toast', async () => {
  const search = await setup()
  fireEvent.keyDown(search, { key: 'Enter' })
  await waitFor(() => expect(api.copyItem).toHaveBeenCalled())
  expect(screen.queryByRole('status')).toBeNull()
})

test('Ctrl+B is ignored with Alt or Meta held', async () => {
  const search = await setup()
  fireEvent.keyDown(search, { key: 'b', ctrlKey: true, altKey: true })
  fireEvent.keyDown(search, { key: 'b', ctrlKey: true, metaKey: true })
  expect(api.updateUi).not.toHaveBeenCalled()
})

test('Ctrl+P toggles the pin from the search box and the grid; auto-repeat is ignored', async () => {
  const search = await setup()
  fireEvent.keyDown(search, { key: 'p', ctrlKey: true })
  expect(api.setItemPinned).toHaveBeenCalledWith(1, true)
  fireEvent.keyDown(search, { key: 'p', ctrlKey: true, repeat: true })
  expect(api.setItemPinned).toHaveBeenCalledTimes(1)
  await toGrid(search)
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
  fireEvent.keyDown(document.activeElement!, { key: 'P', ctrlKey: true })
  expect(api.setItemPinned).toHaveBeenLastCalledWith(2, true)
  expect(api.setItemPinned).toHaveBeenCalledTimes(2)
})

function actions(over: Partial<KeyboardActions> = {}): KeyboardActions {
  const noop = (): void => {}
  return {
    itemCount: 3, columns: 3, selectedIndex: 0, query: '', isSearchFocused: () => false,
    select: vi.fn(), copyAt: vi.fn(), deleteSelected: vi.fn(), focusSearch: noop, focusGrid: noop, clearQuery: noop,
    hideWindow: vi.fn(), nextTab: vi.fn(), toggleSidebar: vi.fn(), previewOpen: false, canOpenPreview: () => true,
    togglePreview: vi.fn(), closePreview: noop, stepPreview: noop, menuOpen: false, openMenuAtSelection: vi.fn(),
    togglePinSelected: vi.fn(), snippetSelected: vi.fn(), dialogOpen: false, openSettings: vi.fn(),
    ...over
  }
}

test('Ctrl+P and Ctrl+S call their actions; with a dialog open only Ctrl+B gets through', () => {
  const a = actions()
  const { unmount } = renderHook(() => useKeyboard(a))
  fireEvent.keyDown(window, { key: 'p', ctrlKey: true })
  fireEvent.keyDown(window, { key: 's', ctrlKey: true })
  fireEvent.keyDown(window, { key: 's', ctrlKey: true, repeat: true })
  expect(a.togglePinSelected).toHaveBeenCalledTimes(1)
  expect(a.snippetSelected).toHaveBeenCalledTimes(1)
  unmount()

  const d = actions({ dialogOpen: true })
  renderHook(() => useKeyboard(d))
  for (const init of [
    { key: 'p', ctrlKey: true }, { key: 's', ctrlKey: true }, { key: 'Enter' }, { key: ' ' }, { key: 'Delete' },
    { key: 'j' }, { key: 'Tab' }, { key: 'Escape' }, { key: '/' }, { key: '1', altKey: true }, { key: 'F10', shiftKey: true }
  ]) fireEvent.keyDown(window, init)
  fireEvent.keyDown(window, { key: ',', ctrlKey: true })
  for (const fn of [d.togglePinSelected, d.snippetSelected, d.copyAt, d.togglePreview, d.deleteSelected, d.select, d.nextTab, d.hideWindow, d.openMenuAtSelection, d.openSettings]) {
    expect(fn).not.toHaveBeenCalled()
  }
  fireEvent.keyDown(window, { key: 'b', ctrlKey: true })
  expect(d.toggleSidebar).toHaveBeenCalledTimes(1)
})

test('Ctrl+P and Ctrl+S do nothing while the preview or the menu is open', () => {
  for (const over of [{ previewOpen: true }, { menuOpen: true }]) {
    const a = actions(over)
    const { unmount } = renderHook(() => useKeyboard(a))
    fireEvent.keyDown(window, { key: 'p', ctrlKey: true })
    fireEvent.keyDown(window, { key: 's', ctrlKey: true })
    expect(a.togglePinSelected).not.toHaveBeenCalled()
    expect(a.snippetSelected).not.toHaveBeenCalled()
    unmount()
  }
})

test('Ctrl+, opens settings from the search box, the grid, the preview and the menu', () => {
  for (const over of [{ isSearchFocused: () => true }, {}, { previewOpen: true }, { menuOpen: true }]) {
    const a = actions(over)
    const { unmount } = renderHook(() => useKeyboard(a))
    fireEvent.keyDown(window, { key: ',', ctrlKey: true })
    fireEvent.keyDown(window, { key: ',', ctrlKey: true, repeat: true })
    fireEvent.keyDown(window, { key: ',', ctrlKey: true, altKey: true })
    expect(a.openSettings).toHaveBeenCalledTimes(1)
    unmount()
  }
})

const settingsPanel = (): HTMLElement | null => screen.queryByRole('dialog', { name: '設定' })

test('U2 U7 Ctrl+, opens settings, grid keys stop, Esc goes back to the list', async () => {
  const search = await setup()
  fireEvent.keyDown(search, { key: ',', ctrlKey: true })
  await screen.findByRole('dialog', { name: '設定' })
  await screen.findByText('✓ Shift を 2 回押すと呼び出せます')
  // 開いているあいだ一覧のキー操作は効かない
  fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
  fireEvent.keyDown(document.activeElement!, { key: 'Delete' })
  fireEvent.keyDown(document.activeElement!, { key: 'Tab' })
  expect(api.copyItem).not.toHaveBeenCalled()
  expect(api.deleteItem).not.toHaveBeenCalled()
  expect(settingsPanel()).toBeTruthy()
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  await waitFor(() => expect(settingsPanel()).toBeNull())
  expect(api.hideWindow).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(search)
})

test('U2 the gear and the tray open settings; ← 戻る closes', async () => {
  await setup()
  fireEvent.click(screen.getByRole('button', { name: '設定' }))
  await screen.findByRole('dialog', { name: '設定' })
  fireEvent.click(screen.getByRole('button', { name: '← 戻る' }))
  await waitFor(() => expect(settingsPanel()).toBeNull())
  act(() => openSettings())
  await screen.findByRole('dialog', { name: '設定' })
})

test('showing the window again closes settings and lands on the list', async () => {
  await setup()
  act(() => openSettings())
  await screen.findByRole('dialog', { name: '設定' })
  act(() => shown())
  expect(settingsPanel()).toBeNull()
  expect(document.activeElement).toBe(screen.getByLabelText('検索'))
  // トレイの「設定…」: 表示の通知のあとに開く通知が届く
  act(() => shown())
  act(() => openSettings())
  await screen.findByRole('dialog', { name: '設定' })
  expect(settingsPanel()!.contains(document.activeElement)).toBe(true)
})

test('the title bar stays visible above the settings panel', async () => {
  await setup()
  act(() => openSettings())
  const panel = await screen.findByRole('dialog', { name: '設定' })
  // パネルはタイトルバー（h-8）の下から始まる。タイトルバーのボタンは押せる
  expect(panel.className).toContain('top-8')
  expect(panel.className).not.toContain('inset-0')
  const gear = screen.getByRole('button', { name: '設定' })
  expect(panel.contains(gear)).toBe(false)
  fireEvent.click(gear)
  expect(settingsPanel()).toBeTruthy()
  expect(screen.getByRole('button', { name: '固定表示' })).toBeTruthy()
})
