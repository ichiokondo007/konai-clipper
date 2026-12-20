import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Item } from '@shared/types'
import App from '../../src/renderer/App'

function item(id: number, over: Partial<Item> = {}): Item {
  return {
    id, kind: 'text', category: 'text', title: `item-${id}`, text: `item-${id}`, html: null, rtf: null, lang: null,
    imagePath: null, thumbPath: null, width: null, height: null, filePaths: null, filesMissing: false,
    contentHash: `h${id}`, createdAt: Date.now(), lastUsedAt: Date.now(), isSnippet: false, isPinned: false,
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
    getSettings: vi.fn(async () => ({ sidebarOpen: true }))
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
  expect(dialog()!.querySelectorAll('button, a, input, [tabindex]').length).toBe(0)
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
  let notify: () => void = () => {}
  api.onItemsChanged = vi.fn((cb: () => void) => { notify = cb; return () => {} })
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
