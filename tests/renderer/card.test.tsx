import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { Item } from '@shared/types'
import { Card } from '../../src/renderer/components/Card'

function item(over: Partial<Item>): Item {
  return {
    id: 1, kind: 'text', category: 'text', title: 'こんにちは', text: 'こんにちは', html: null, rtf: null, lang: null,
    imagePath: null, thumbPath: null, width: null, height: null, filePaths: null, filesMissing: false,
    contentHash: 'h', createdAt: Date.now() - 5 * 60_000, lastUsedAt: Date.now() - 5 * 60_000,
    isSnippet: false, isPinned: false, ...over
  }
}

beforeEach(() => {
  vi.stubGlobal('clipper', { fileUrl: (p: string) => `clip-file://local/${encodeURIComponent(p)}` })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('card shows title, kind label and time, without tags or emoji', () => {
  const { container } = render(<Card item={item({})} selected={false} onClick={() => {}} />)
  expect(screen.getAllByText('こんにちは').length).toBeGreaterThan(0)
  expect(screen.getByText('テキスト')).toBeTruthy()
  expect(screen.getByText('5分前')).toBeTruthy()
  expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u)
})

test('code card shows language name in footer', () => {
  render(<Card item={item({ kind: 'code', lang: 'sql', text: 'SELECT 1', title: 'SELECT 1' })} selected={false} onClick={() => {}} />)
  expect(screen.getByText('SQL')).toBeTruthy()
})

test('missing file card is dimmed and says 見つかりません', () => {
  render(<Card item={item({ kind: 'file', title: 'a.txt', filePaths: ['/x/a.txt'], filesMissing: true })} selected={false} onClick={() => {}} />)
  expect(screen.getByText('見つかりません')).toBeTruthy()
  expect(screen.getByTestId('card').className).toMatch(/opacity/)
})

test('color card renders swatch with the color', () => {
  render(<Card item={item({ kind: 'color', text: '#BD93F9', title: '#BD93F9' })} selected={false} onClick={() => {}} />)
  expect(screen.getByTestId('swatch').style.backgroundColor).toBe('rgb(189, 147, 249)')
})

test('table card shows the 表 mark; plain text card does not', () => {
  const { unmount } = render(<Card item={item({ text: 'A\tB\n1\t2', title: 'A B', contentHash: 'tbl' })} selected={false} onClick={() => {}} />)
  expect(screen.getByText('表')).toBeTruthy()
  unmount()
  render(<Card item={item({})} selected={false} onClick={() => {}} />)
  expect(screen.queryByText('表')).toBeNull()
})
