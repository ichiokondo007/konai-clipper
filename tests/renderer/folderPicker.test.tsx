import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Folder, FolderResult } from '@shared/types'
import { FolderPicker } from '../../src/renderer/components/FolderPicker'

afterEach(cleanup)

const DEV: Folder = { id: 1, parentId: null, name: 'Dev' }
const SQL: Folder = { id: 2, parentId: 1, name: 'SQL' }
const DEEP: Folder = { id: 3, parentId: 2, name: 'Deep' }
const OTHER: Folder = { id: 4, parentId: null, name: 'Other' }
const FOLDERS = [DEV, SQL, DEEP, OTHER]

type OnCreate = (name: string, parentId: number | null) => Promise<FolderResult>

function setup(initial: number | null = null, onCreate: OnCreate = vi.fn(async (): Promise<FolderResult> => ({ ok: false, reason: 'invalid' }))) {
  const onPick = vi.fn()
  const onClose = vi.fn()
  render(<FolderPicker title="スニペットに登録" folders={FOLDERS} initial={initial} onPick={onPick} onCreate={onCreate} onClose={onClose} />)
  return { onPick, onClose, onCreate }
}

const list = (): HTMLElement => screen.getByRole('listbox', { name: '区分' })
const highlighted = (): string | undefined => screen.getAllByRole('option').find((o) => o.getAttribute('aria-selected') === 'true')?.textContent ?? undefined

test('shows 区分なし and the whole tree opened, titled by the caller', () => {
  setup()
  expect(screen.getByRole('dialog', { name: 'スニペットに登録' })).toBeTruthy()
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['区分なし', 'Dev', 'SQL', 'Deep', 'Other'])
  expect(highlighted()).toBe('区分なし')
  expect(document.activeElement).toBe(list())
})

test('arrow keys move, Enter picks; starts on initial', () => {
  const { onPick } = setup(2)
  expect(highlighted()).toBe('SQL')
  fireEvent.keyDown(list(), { key: 'ArrowDown' })
  expect(highlighted()).toBe('Deep')
  fireEvent.keyDown(list(), { key: 'ArrowDown' })
  fireEvent.keyDown(list(), { key: 'ArrowDown' }) // 末尾で止まる
  expect(highlighted()).toBe('Other')
  fireEvent.keyDown(list(), { key: 'ArrowUp' })
  fireEvent.keyDown(list(), { key: 'Enter' })
  expect(onPick).toHaveBeenCalledWith(3)
})

test('Enter on 区分なし picks null; double-click picks the row', () => {
  const { onPick } = setup()
  fireEvent.keyDown(list(), { key: 'Enter' })
  expect(onPick).toHaveBeenLastCalledWith(null)
  fireEvent.doubleClick(screen.getByRole('option', { name: 'Other' }))
  expect(onPick).toHaveBeenLastCalledWith(4)
})

test('Enter while composing (IME) does not pick', () => {
  const { onPick } = setup()
  fireEvent.keyDown(list(), { key: 'Enter', isComposing: true })
  fireEvent.keyDown(list(), { key: 'Enter', keyCode: 229 })
  expect(onPick).not.toHaveBeenCalled()
})

test('an unknown initial starts on 区分なし', () => {
  setup(99)
  expect(highlighted()).toBe('区分なし')
})

test('new folder is created inside the highlighted folder, or at top level for 区分なし / depth 3', async () => {
  const onCreate = vi.fn(async (name: string, parentId: number | null): Promise<FolderResult> => ({ ok: true, folder: { id: 10, parentId, name } }))
  setup(1, onCreate)
  expect(screen.getByRole('button', { name: '新しい区分（Dev の中）…' })).toBeTruthy()
  fireEvent.click(screen.getByRole('option', { name: 'Deep' }))
  expect(screen.getByRole('button', { name: '新しい区分…' })).toBeTruthy()
  fireEvent.click(screen.getByRole('option', { name: '区分なし' }))
  expect(screen.getByRole('button', { name: '新しい区分…' })).toBeTruthy()

  fireEvent.click(screen.getByRole('option', { name: 'SQL' }))
  fireEvent.click(screen.getByRole('button', { name: '新しい区分（SQL の中）…' }))
  const input = screen.getByRole('textbox', { name: '区分の名前' })
  expect(document.activeElement).toBe(input)
  fireEvent.change(input, { target: { value: '  Views ' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith('Views', 2))
  // 作った区分が（親の folders が読み直される前でも）出て、強調される
  await waitFor(() => expect(highlighted()).toBe('Views'))
  expect(screen.queryByRole('textbox', { name: '区分の名前' })).toBeNull()
  expect(document.activeElement).toBe(list())
})

test('creating at depth 3 goes to the top level', async () => {
  const onCreate = vi.fn(async (name: string, parentId: number | null): Promise<FolderResult> => ({ ok: true, folder: { id: 11, parentId, name } }))
  setup(3, onCreate)
  fireEvent.click(screen.getByRole('button', { name: '新しい区分…' }))
  const input = screen.getByRole('textbox', { name: '区分の名前' })
  fireEvent.change(input, { target: { value: 'Top' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(onCreate).toHaveBeenCalledWith('Top', null))
})

test('invalid names and API errors are shown; Esc in the name field cancels only the name', async () => {
  const onCreate = vi.fn(async (): Promise<FolderResult> => ({ ok: false, reason: 'duplicate' }))
  const { onClose, onPick } = setup(null, onCreate)
  fireEvent.click(screen.getByRole('button', { name: '新しい区分…' }))
  const input = screen.getByRole('textbox', { name: '区分の名前' })
  fireEvent.change(input, { target: { value: 'a/b' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByText('1〜40 文字で、/ は使えません')).toBeTruthy()
  expect(onCreate).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: 'Dev' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByText('同じ名前の区分があります')).toBeTruthy()
  expect(onPick).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(screen.queryByRole('textbox', { name: '区分の名前' })).toBeNull()
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.keyDown(list(), { key: 'Escape' })
  expect(onClose).toHaveBeenCalled()
})

test('a failed create call says it could not save', async () => {
  const onCreate = vi.fn(async (): Promise<FolderResult> => {
    throw new Error('ipc')
  })
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { onPick } = setup(null, onCreate)
  fireEvent.click(screen.getByRole('button', { name: '新しい区分…' }))
  const input = screen.getByRole('textbox', { name: '区分の名前' })
  fireEvent.change(input, { target: { value: 'Dev' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByText('保存できませんでした')).toBeTruthy()
  expect(screen.queryByText('区分が見つかりません')).toBeNull()
  expect(onPick).not.toHaveBeenCalled()
  err.mockRestore()
})
