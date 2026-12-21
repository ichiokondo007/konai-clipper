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

beforeEach(() => {
  items = [item(1), item(2), item(3)]
  api = {
    search: vi.fn(async () => items),
    copyItem: vi.fn(async () => {}),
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
    getSettings: vi.fn(async () => ({ sidebarOpen: true, infoOpen: true })),
    onSettingsChanged: vi.fn(() => () => {}),
    onOpenSettings: vi.fn(() => () => {}),
    saveImage: vi.fn(async () => ({ ok: true }))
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

const dialog = (): HTMLElement | null => screen.queryByRole('dialog')

test('Space opens preview of selected item and Escape closes it without hiding window', async () => {
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  expect(dialog()).not.toBeNull()
  fireEvent.keyDown(grid, { key: 'Escape' })
  expect(dialog()).toBeNull()
  expect(api.hideWindow).not.toHaveBeenCalled()
})

test('Space again closes the preview', async () => {
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  fireEvent.keyDown(grid, { key: ' ' })
  expect(dialog()).toBeNull()
})

test('Space in the search box types a space instead of opening preview', async () => {
  const search = await setup()
  const notPrevented = fireEvent.keyDown(search, { key: ' ' })
  expect(notPrevented).toBe(true)
  expect(dialog()).toBeNull()
})

test('ArrowRight in preview shows next item and leaves selection there after closing', async () => {
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  expect(dialog()!.textContent).toContain('item-2')
  fireEvent.keyDown(grid, { key: 'Escape' })
  fireEvent.keyDown(grid, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(2)
})

test('Enter in preview copies the shown item', async () => {
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  fireEvent.keyDown(grid, { key: 'l' })
  fireEvent.keyDown(grid, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(2)
})

test('other keys are ignored while the preview is open', async () => {
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  fireEvent.keyDown(grid, { key: 'Delete' })
  fireEvent.keyDown(grid, { key: '/' })
  fireEvent.keyDown(grid, { key: '3', altKey: true })
  expect(api.deleteItem).not.toHaveBeenCalled()
  expect(api.copyItem).not.toHaveBeenCalled()
  expect(dialog()).not.toBeNull()
})

test('clicking the backdrop closes the preview, clicking the panel does not', async () => {
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  fireEvent.click(screen.getByTestId('preview-meta'))
  expect(dialog()).not.toBeNull()
  fireEvent.click(screen.getByTestId('preview-backdrop'))
  expect(dialog()).toBeNull()
})

test('image preview uses the original image, not the thumbnail, with size/format meta', async () => {
  items = [item(1, { kind: 'image', title: 'img', text: null, imagePath: '/d/orig.png', thumbPath: '/d/thumb.jpg', width: 1920, height: 1080 })]
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  const img = dialog()!.querySelector('img')!
  expect(img.getAttribute('src')).toBe('url:/d/orig.png')
  expect(screen.getByTestId('preview-meta').textContent).toMatch(/^1920×1080 · PNG · /)
})

test('text meta shows lines and characters; file meta shows count and paths', async () => {
  items = [item(1, { text: 'ab\ncd', title: 'ab' }), item(2, { kind: 'file', title: 'f', text: null, filePaths: ['/a/x.txt', '/a/y.txt'], filesMissing: true })]
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  expect(screen.getByTestId('preview-meta').textContent).toMatch(/^2 行 · 5 文字 · /)
  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  expect(screen.getByTestId('preview-meta').textContent).toMatch(/^2 件 · /)
  expect(dialog()!.textContent).toContain('/a/y.txt')
})

test('code preview shows the full text, highlighted', async () => {
  const code = 'select 1;\n' + 'select 2;\n'.repeat(10)
  items = [item(1, { kind: 'code', lang: 'sql', text: code, title: 'select 1;' })]
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  const pre = dialog()!.querySelector('pre')!
  expect(pre.querySelector('.hljs-keyword')).not.toBeNull()
  expect(pre.textContent).toBe(code)
})

test('clicking inside the panel then closing with Esc keeps Space working', async () => {
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  fireEvent.mouseDown(screen.getByTestId('preview-meta'))
  fireEvent.click(screen.getByTestId('preview-meta'))
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  expect(dialog()).toBeNull()
  await waitFor(() => expect(document.activeElement).toBe(grid))
  fireEvent.keyDown(document.activeElement!, { key: ' ' })
  expect(dialog()).not.toBeNull()
})

test('the overlay has no focusable controls', async () => {
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  // ボタンはあるが Tab で辿れない（tabIndex=-1）。それ以外のフォーカスできる要素は無い
  expect(dialog()!.querySelectorAll('a, input, select, textarea, [tabindex]:not([tabindex="-1"])').length).toBe(0)
  const buttons = [...dialog()!.querySelectorAll('button')]
  expect(buttons.length).toBeGreaterThan(0)
  for (const b of buttons) expect(b.getAttribute('tabindex')).toBe('-1')
  expect(dialog()!.getAttribute('aria-modal')).toBe('true')
})

test('trailing newline does not count as an extra line', async () => {
  items = [item(1, { text: 'a\nb\n', title: 'a' })]
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  expect(screen.getByTestId('preview-meta').textContent).toMatch(/^2 行 · 4 文字 · /)
})

test('arrows clamp at the first and last item', async () => {
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  fireEvent.keyDown(grid, { key: 'ArrowLeft' })
  expect(dialog()!.textContent).toContain('item-1')
  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  expect(dialog()!.textContent).toContain('item-3')
  fireEvent.keyDown(grid, { key: 'Enter' })
  expect(api.copyItem).toHaveBeenCalledWith(3)
})

test('an items reload does not swap the previewed item; if it vanishes the preview closes', async () => {
  const listeners = new Set<() => void>() // useItems と useFolders の両方が購読する
  const notify = (): void => listeners.forEach((cb) => cb())
  api.onItemsChanged = vi.fn((cb: () => void) => { listeners.add(cb); return () => listeners.delete(cb) })
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  fireEvent.keyDown(grid, { key: ' ' })
  items = [item(0), ...items]
  notify()
  await waitFor(() => expect(screen.getAllByTestId('card')).toHaveLength(4))
  expect(dialog()!.textContent).toContain('item-2')
  items = items.filter((i) => i.id !== 2)
  notify()
  await waitFor(() => expect(dialog()).toBeNull())
})

test('re-showing the window while previewing closes it and leaves focus in the search box', async () => {
  let shown: () => void = () => {}
  api.onShown = vi.fn((cb: () => void) => { shown = cb; return () => {} })
  const search = await setup()
  const grid = await toGrid(search)
  fireEvent.keyDown(grid, { key: ' ' })
  act(() => shown())
  expect(dialog()).toBeNull()
  await waitFor(() => expect(document.activeElement).toBe(search))
})

const img = (): HTMLImageElement => dialog()!.querySelector('img')!
const button = (name: string): HTMLElement => within(dialog()!).getByRole('button', { name })

test('image preview: + zooms, r rotates, 0 fits; switching item resets the view', async () => {
  items = [
    item(1, { kind: 'image', category: 'image', title: 'a', text: null, imagePath: '/d/a.png' }),
    item(2, { kind: 'image', category: 'image', title: 'b', text: null, imagePath: '/d/b.png' })
  ]
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  expect(button('全体表示').getAttribute('aria-pressed')).toBe('true')
  expect(img().style.transform).toContain('rotate(0deg) scale(1)')
  fireEvent.keyDown(grid, { key: '+' })
  expect(img().style.transform).toContain('scale(1.5)')
  expect(button('全体表示').getAttribute('aria-pressed')).toBe('false')
  fireEvent.keyDown(grid, { key: '=' })
  expect(img().style.transform).toContain('scale(2)')
  fireEvent.keyDown(grid, { key: '-' })
  expect(img().style.transform).toContain('scale(1.5)')
  fireEvent.keyDown(grid, { key: '+', isComposing: true }) // IME 変換中は無視
  expect(img().style.transform).toContain('scale(1.5)')
  fireEvent.keyDown(grid, { key: 'r' })
  expect(img().style.transform).toContain('rotate(90deg)')
  fireEvent.keyDown(grid, { key: '0' })
  expect(button('全体表示').getAttribute('aria-pressed')).toBe('true')
  expect(img().style.transform).toContain('rotate(90deg) scale(1)')
  fireEvent.click(button('拡大'))
  fireEvent.click(button('回転'))
  expect(img().style.transform).toContain('rotate(180deg) scale(1.5)')
  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  expect(img().getAttribute('src')).toBe('url:/d/b.png')
  expect(img().style.transform).toContain('translate(0px, 0px) rotate(0deg) scale(1)')
  expect(button('全体表示').getAttribute('aria-pressed')).toBe('true')
})

test('zoom keys do nothing for text, and the side arrows step between items', async () => {
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  fireEvent.keyDown(grid, { key: '+' })
  expect(dialog()!.querySelector('img')).toBeNull()
  expect(screen.queryByRole('button', { name: '拡大' })).toBeNull()
  expect(button('前へ').getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(button('前へ'))
  expect(dialog()!.textContent).toContain('item-1')
  fireEvent.click(button('次へ'))
  expect(dialog()!.textContent).toContain('item-2')
  fireEvent.click(button('次へ'))
  expect(button('次へ').getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(button('閉じる'))
  expect(dialog()).toBeNull()
})

test('INFO pane toggles with i and the button, and persists via updateUi', async () => {
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  expect(screen.getByTestId('preview-info')).not.toBeNull()
  fireEvent.keyDown(grid, { key: 'i' })
  expect(screen.queryByTestId('preview-info')).toBeNull()
  expect(api.updateUi).toHaveBeenLastCalledWith({ infoOpen: false })
  fireEvent.click(button('INFO'))
  expect(screen.getByTestId('preview-info')).not.toBeNull()
  expect(api.updateUi).toHaveBeenLastCalledWith({ infoOpen: true })
  // 閉じて開き直しても開閉状態は保たれる
  fireEvent.keyDown(grid, { key: 'i' })
  fireEvent.keyDown(grid, { key: 'Escape' })
  fireEvent.keyDown(grid, { key: ' ' })
  expect(screen.queryByTestId('preview-info')).toBeNull()
})

test('INFO starts closed when the saved setting says so', async () => {
  api.getSettings = vi.fn(async () => ({ sidebarOpen: true, infoOpen: false }))
  const grid = await toGrid(await setup())
  await waitFor(() => expect(api.getSettings).toHaveBeenCalled())
  await act(async () => {})
  fireEvent.keyDown(grid, { key: ' ' })
  expect(screen.queryByTestId('preview-info')).toBeNull()
})

test('INFO shows created/last used time and file paths', async () => {
  items = [
    item(1, { text: 'ab\ncd', title: 'ab', createdAt: new Date(2026, 11, 20, 9, 5).getTime(), lastUsedAt: new Date(2026, 11, 21, 18, 30).getTime() }),
    item(2, { kind: 'file', category: 'file', title: 'f', text: null, filePaths: ['/a/x.txt', '/a/y.txt'] }),
    item(3, { kind: 'image', category: 'image', title: 'i', text: null, imagePath: '/d/i.png', width: 640, height: 480 })
  ]
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  const info = (): string => screen.getByTestId('preview-info').textContent!
  expect(info()).toContain('テキスト')
  expect(info()).toContain('5 文字')
  expect(info()).toContain('2 行')
  expect(info()).toContain('2026/12/20 09:05')
  expect(info()).toContain('2026/12/21 18:30')
  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  expect(info()).toContain('ファイル')
  expect(info()).toContain('2 件')
  expect(info()).toContain('/a/x.txt')
  expect(info()).toContain('/a/y.txt')
  expect(info()).not.toContain('行数')
  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  expect(info()).toContain('画像')
  expect(info()).toContain('640×480')
  expect(info()).toContain('PNG')
})

test('save button only for images; failed save shows a toast and keeps the window', async () => {
  items = [item(1, { kind: 'image', category: 'image', title: 'a', text: null, imagePath: '/d/a.png' }), item(2)]
  api.saveImage = vi.fn(async () => ({ ok: false }))
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  fireEvent.click(button('保存'))
  expect(api.saveImage).toHaveBeenCalledWith(1)
  await screen.findByText('保存できませんでした')
  expect(api.hideWindow).not.toHaveBeenCalled()
  expect(dialog()).not.toBeNull()
  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  expect(screen.queryByRole('button', { name: '保存' })).toBeNull()
  fireEvent.click(button('コピー'))
  expect(api.copyItem).toHaveBeenCalledWith(2)
})

test('canceled save shows nothing', async () => {
  items = [item(1, { kind: 'image', category: 'image', title: 'a', text: null, imagePath: '/d/a.png' })]
  api.saveImage = vi.fn(async () => ({ ok: false, canceled: true }))
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  fireEvent.click(button('保存'))
  await waitFor(() => expect(api.saveImage).toHaveBeenCalled())
  await act(async () => {})
  expect(screen.queryByText('保存できませんでした')).toBeNull()
  expect(dialog()).not.toBeNull()
})

test('image file preview shows the thumbnail with zoom tools but no save button', async () => {
  items = [item(1, { kind: 'file', category: 'image', title: 'pic', text: null, thumbPath: '/d/t.png', filePaths: ['/p/pic.jpg'] })]
  const grid = await toGrid(await setup())
  fireEvent.keyDown(grid, { key: ' ' })
  expect(img().getAttribute('src')).toBe('url:/d/t.png')
  expect(button('拡大')).not.toBeNull()
  expect(screen.queryByRole('button', { name: '保存' })).toBeNull()
  expect(screen.getByTestId('preview-info').textContent).toContain('/p/pic.jpg')
  fireEvent.keyDown(grid, { key: '+' })
  expect(img().style.transform).toContain('scale(1.5)')
})

test('INFO shows the folder path for snippets', async () => {
  api.listFolders = vi.fn(async () => [{ id: 1, parentId: null, name: 'Dev' }, { id: 2, parentId: 1, name: 'SQL' }])
  items = [item(1, { isSnippet: true, folderId: 2 }), item(2, { isSnippet: true }), item(3)]
  const grid = await toGrid(await setup())
  await screen.findByRole('button', { name: /^SQL/ })
  fireEvent.keyDown(grid, { key: ' ' })
  const rows = (): Record<string, string> =>
    Object.fromEntries(within(screen.getByTestId('preview-info')).getAllByRole('term').map((dt) => [dt.textContent, dt.nextElementSibling?.textContent ?? '']))
  expect(rows()['区分']).toBe('Dev/SQL')
  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  expect(rows()['区分']).toBe('区分なし')
  fireEvent.keyDown(grid, { key: 'ArrowRight' })
  expect(rows()).not.toHaveProperty('区分')
})
