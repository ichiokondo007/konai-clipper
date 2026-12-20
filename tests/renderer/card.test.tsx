import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Item } from '@shared/types'
import { cardDetail } from '../../src/renderer/lib/kind'
import { Card } from '../../src/renderer/components/Card'

function item(over: Partial<Item>): Item {
  return {
    id: 1, kind: 'text', category: 'text', title: 'こんにちは', text: 'こんにちは', html: null, rtf: null, lang: null,
    imagePath: null, thumbPath: null, width: null, height: null, filePaths: null, filesMissing: false,
    contentHash: 'h', createdAt: Date.now() - 5 * 60_000, lastUsedAt: Date.now() - 5 * 60_000,
    isSnippet: false, isPinned: false, folderId: null, ...over
  }
}

beforeEach(() => {
  vi.stubGlobal('clipper', { fileUrl: (p: string) => `clip-file://local/${encodeURIComponent(p)}` })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const noop = (): void => {}
const renderCard = (
  over: Partial<Item>,
  extra: { onClick?: () => void; onDelete?: () => void; onCopy?: () => void; onTogglePin?: () => void; showPin?: boolean } = {}
): ReturnType<typeof render> =>
  render(
    <Card
      item={item(over)}
      selected={false}
      onClick={extra.onClick ?? noop}
      onDelete={extra.onDelete ?? noop}
      onCopy={extra.onCopy ?? noop}
      showPin={extra.showPin ?? false}
      onTogglePin={extra.onTogglePin ?? noop}
    />
  )

test('card shows title and time, without tags or emoji', () => {
  const { container } = renderCard({})
  expect(screen.getAllByText('こんにちは').length).toBeGreaterThan(0)
  expect(screen.getByText('5分前')).toBeTruthy()
  expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u)
})

test('card header shows the category label and detail', () => {
  const { unmount } = renderCard({ kind: 'image', category: 'image', title: 'image', imagePath: '/x.png', thumbPath: '/t.png', width: 424, height: 168 })
  expect(screen.getByText('画像')).toBeTruthy()
  expect(screen.getByText('424×168')).toBeTruthy()
  expect(screen.queryByText('image')).toBeNull() // タイトル行は出さない
  unmount()
  const b = renderCard({ kind: 'code', category: 'cli', lang: 'sql', text: 'SELECT 1', title: 'SELECT 1' })
  expect(screen.getByText('CLI')).toBeTruthy()
  expect(screen.getByText('SQL')).toBeTruthy()
  b.unmount()
  const c = renderCard({ text: 'あいう', title: 'あいう' })
  expect(screen.getByText('テキスト')).toBeTruthy()
  expect(screen.getByText('3 文字')).toBeTruthy()
  c.unmount()
  renderCard({ kind: 'url', category: 'notion', text: 'https://www.notion.so/x', title: 'x' })
  expect(screen.getByText('Notion リンク')).toBeTruthy()
})

test('cardDetail covers files, folders and commands', () => {
  expect(cardDetail(item({ kind: 'file', category: 'file', filePaths: ['/a', '/b', '/c'] }))).toBe('3 件')
  expect(cardDetail(item({ kind: 'file', category: 'folder', filePaths: ['/a'] }))).toBeNull()
  expect(cardDetail(item({ kind: 'image', category: 'image', width: null, height: null }))).toBeNull()
  expect(cardDetail(item({ category: 'cli', text: 'ls -la', title: 'ls -la' }))).toBe('6 文字')
  expect(cardDetail(item({ kind: 'url', category: 'url' }))).toBeNull()
})

test('cli command card shows the body in monospace', () => {
  renderCard({ category: 'cli', text: 'git status\nfoo', title: 'git status' })
  expect(screen.getByText(/git status/, { selector: 'pre' })).toBeTruthy()
})

test('delete button deletes without selecting the card', () => {
  const onClick = vi.fn()
  const onDelete = vi.fn()
  renderCard({}, { onClick, onDelete })
  const btn = screen.getByRole('button', { name: '削除' })
  expect(btn.tabIndex).toBe(-1)
  fireEvent.click(btn)
  expect(onDelete).toHaveBeenCalledTimes(1)
  expect(onClick).not.toHaveBeenCalled()
})

test('copy button copies without selecting the card', () => {
  const onClick = vi.fn()
  const onCopy = vi.fn()
  renderCard({}, { onClick, onCopy })
  const btn = screen.getByRole('button', { name: 'コピー' })
  expect(btn.tabIndex).toBe(-1)
  fireEvent.click(btn)
  expect(onCopy).toHaveBeenCalledTimes(1)
  expect(onClick).not.toHaveBeenCalled()
})

test('missing file header says 見つかりません and the card is dimmed', () => {
  renderCard({ kind: 'file', category: 'file', title: 'a.txt', filePaths: ['/x/a.txt'], filesMissing: true })
  expect(screen.getByText('見つかりません')).toBeTruthy()
  expect(screen.getByTestId('card').className).toMatch(/opacity/)
})

test('color card renders swatch with the color', () => {
  render(<Card item={item({ kind: 'color', text: '#BD93F9', title: '#BD93F9' })} selected={false} onClick={() => {}} onDelete={() => {}} onCopy={() => {}} showPin={false} onTogglePin={() => {}} />)
  expect(screen.getByTestId('swatch').style.backgroundColor).toBe('rgb(189, 147, 249)')
})

test('table card still shows the 表 mark in the header; plain text card does not', () => {
  const { unmount } = renderCard({ text: 'A\tB\n1\t2', title: 'A B', contentHash: 'tbl' })
  expect(screen.getByText('表')).toBeTruthy()
  unmount()
  renderCard({})
  expect(screen.queryByText('表')).toBeNull()
})

test('star toggles pin without selecting; hidden when showPin is false', () => {
  const onClick = vi.fn()
  const onTogglePin = vi.fn()
  const { unmount } = renderCard({ isPinned: true }, { onClick, onTogglePin, showPin: true })
  const star = screen.getByRole('button', { name: 'ピンを外す' })
  expect(star.getAttribute('aria-pressed')).toBe('true')
  expect(star.tabIndex).toBe(-1)
  fireEvent.click(star)
  fireEvent.doubleClick(star)
  fireEvent.contextMenu(star)
  expect(onTogglePin).toHaveBeenCalledTimes(1)
  expect(onClick).not.toHaveBeenCalled()
  unmount()
  const b = renderCard({}, { showPin: true })
  const off = screen.getByRole('button', { name: 'ピン止め' })
  expect(off.getAttribute('aria-pressed')).toBe('false')
  // ★ は「コピー」の右
  const names = screen.getAllByRole('button').map((x) => x.getAttribute('aria-label'))
  expect(names.indexOf('ピン止め')).toBe(names.indexOf('コピー') + 1)
  b.unmount()
  renderCard({ isPinned: true }, { showPin: false })
  expect(screen.queryByRole('button', { name: /ピン/ })).toBeNull()
})
