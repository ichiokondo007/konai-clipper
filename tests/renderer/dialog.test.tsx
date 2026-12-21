import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Item } from '@shared/types'
import App from '../../src/renderer/App'
import { ConfirmDialog, NameDialog } from '../../src/renderer/components/Dialog'

function item(id: number): Item {
  return {
    id, kind: 'text', category: 'text', title: `item-${id}`, text: `item-${id}`, html: null, rtf: null, lang: null,
    imagePath: null, thumbPath: null, width: null, height: null, filePaths: null, filesMissing: false,
    contentHash: `h${id}`, createdAt: Date.now(), lastUsedAt: Date.now(), isSnippet: false, isPinned: false, folderId: null
  }
}

let api: Record<string, any>

beforeEach(() => {
  const items = [item(1), item(2), item(3)]
  api = {
    search: vi.fn(async () => items),
    copyItem: vi.fn(async () => ({ ok: true })),
    deleteItem: vi.fn(async () => {}),
    restoreItem: vi.fn(async () => {}),
    hideWindow: vi.fn(),
    fileUrl: (p: string) => p,
    onShown: vi.fn(() => () => {}),
    onItemsChanged: vi.fn(() => () => {}),
    onThemeChanged: vi.fn(() => () => {}),
    isPinned: vi.fn(async () => false),
    setPinned: vi.fn(async (on: boolean) => on),
    resizeBy: vi.fn(async () => {}),
    countByCategory: vi.fn(async () => ({ all: 3, text: 3, cli: 0, url: 0, notion: 0, file: 0, folder: 0, image: 0, other: 0 })),
    updateUi: vi.fn(async () => {}),
    getSettings: vi.fn(async () => ({ sidebarOpen: true, infoOpen: true })),
    onSettingsChanged: vi.fn(() => () => {}),
    onOpenSettings: vi.fn(() => () => {}),
    setItemPinned: vi.fn(async () => {}),
    listFolders: vi.fn(async () => []),
    folderCounts: vi.fn(async () => ({ byFolder: {}, none: 0 })),
    createFolder: vi.fn(async (name: string, parentId: number | null) => ({ ok: true, folder: { id: 9, parentId, name } })),
    renameFolder: vi.fn(async () => ({ ok: true, folder: { id: 9, parentId: null, name: 'x' } })),
    deleteFolder: vi.fn(async () => 0)
  }
  vi.stubGlobal('clipper', api)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function selectedCardTitle(): string | undefined {
  const card = screen.getAllByTestId('card').find((c) => c.className.includes('ring-accent'))
  return card?.querySelector('.font-semibold.text-text')?.textContent ?? undefined
}

async function openCreateDialog(): Promise<HTMLInputElement> {
  render(<App />)
  await screen.findAllByTestId('card')
  const search = screen.getByLabelText('検索')
  fireEvent.keyDown(search, { key: 'ArrowDown' }) // グリッドへ
  await waitFor(() => expect(document.activeElement).not.toBe(search))
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
  expect(selectedCardTitle()).toBe('item-2')
  fireEvent.click(screen.getByRole('button', { name: '区分を作成' }))
  const dialog = await screen.findByRole('dialog', { name: '区分を作成' })
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  const input = screen.getByRole('textbox', { name: '区分の名前' }) as HTMLInputElement
  await waitFor(() => expect(document.activeElement).toBe(input))
  return input
}

test('typing j, Delete, Space and Enter in NameDialog never reaches the grid', async () => {
  const input = await openCreateDialog()
  for (const key of ['j', 'k', 'l', 'Delete', ' ', 'Tab', '/', 'F10']) fireEvent.keyDown(input, { key })
  fireEvent.keyDown(input, { key: '1', altKey: true })
  fireEvent.keyDown(input, { key: 'p', ctrlKey: true })
  expect(api.deleteItem).not.toHaveBeenCalled()
  expect(api.copyItem).not.toHaveBeenCalled()
  expect(api.setItemPinned).not.toHaveBeenCalled()
  expect(api.hideWindow).not.toHaveBeenCalled()
  expect(screen.queryByRole('menu')).toBeNull()
  expect(screen.queryByRole('dialog', { name: 'プレビュー' })).toBeNull()
  expect(selectedCardTitle()).toBe('item-2')
  expect(screen.getByRole('tab', { name: '履歴' }).getAttribute('aria-selected')).toBe('true')

  fireEvent.change(input, { target: { value: '  jk  ' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(api.createFolder).toHaveBeenCalledWith('jk', null))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(api.copyItem).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(screen.getAllByTestId('card')[0].parentElement)
})

test('NameDialog shows the error and stays open when the name is a duplicate', async () => {
  api.createFolder.mockResolvedValue({ ok: false, reason: 'duplicate' })
  const input = await openCreateDialog()
  fireEvent.change(input, { target: { value: 'Dev' } })
  fireEvent.click(screen.getByRole('button', { name: 'OK' }))
  expect(await screen.findByText('同じ名前の区分があります')).toBeTruthy()
  expect(screen.getByRole('dialog', { name: '区分を作成' })).toBeTruthy()
})

test('NameDialog says it could not save when the API call itself fails', async () => {
  api.createFolder.mockRejectedValue(new Error('ipc'))
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  const input = await openCreateDialog()
  fireEvent.change(input, { target: { value: 'Dev' } })
  fireEvent.click(screen.getByRole('button', { name: 'OK' }))
  expect(await screen.findByText('保存できませんでした')).toBeTruthy()
  expect(screen.queryByText('区分が見つかりません')).toBeNull()
  expect(screen.getByRole('dialog', { name: '区分を作成' })).toBeTruthy()
  err.mockRestore()
})

test('an invalid name is rejected without calling the API', async () => {
  const input = await openCreateDialog()
  fireEvent.change(input, { target: { value: 'a/b' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByText('1〜40 文字で、/ は使えません')).toBeTruthy()
  expect(api.createFolder).not.toHaveBeenCalled()
})

test('Escape and a backdrop click close the dialog and focus returns to the grid', async () => {
  const input = await openCreateDialog()
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.hideWindow).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(screen.getAllByTestId('card')[0].parentElement)

  fireEvent.click(screen.getByRole('button', { name: '区分を作成' }))
  await screen.findByRole('dialog')
  fireEvent.click(screen.getByTestId('dialog-backdrop'))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('Enter during IME composition does not submit', async () => {
  const onSubmit = vi.fn(async () => null)
  render(<NameDialog title="区分を作成" initial="" onSubmit={onSubmit} onClose={() => {}} />)
  const input = screen.getByRole('textbox', { name: '区分の名前' })
  fireEvent.change(input, { target: { value: 'にほんご' } })
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
  expect(onSubmit).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(onSubmit).toHaveBeenCalledWith('にほんご')
})

test('NameDialog starts with the initial name and cancel closes without submitting', () => {
  const onSubmit = vi.fn(async () => null)
  const onClose = vi.fn()
  render(<NameDialog title="名前を変更" initial="Dev" onSubmit={onSubmit} onClose={onClose} />)
  expect((screen.getByRole('textbox', { name: '区分の名前' }) as HTMLInputElement).value).toBe('Dev')
  fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
  expect(onClose).toHaveBeenCalled()
  expect(onSubmit).not.toHaveBeenCalled()
})

test('ConfirmDialog confirms or cancels', () => {
  const onConfirm = vi.fn()
  const onClose = vi.fn()
  render(<ConfirmDialog message="消しますか" confirmLabel="削除" onConfirm={onConfirm} onClose={onClose} />)
  expect(screen.getByRole('dialog').textContent).toContain('消しますか')
  fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
  expect(onConfirm).not.toHaveBeenCalled()
  expect(onClose).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: '削除' }))
  expect(onConfirm).toHaveBeenCalledTimes(1)
})
