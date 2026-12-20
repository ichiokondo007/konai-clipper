import { expect, test, vi } from 'vitest'
import type { Item } from '../../src/shared/types'
import { htmlTableRows } from '../../src/renderer/lib/htmlTable'
import { tableOf } from '../../src/renderer/lib/tableOf'

test('simple html table', () => {
  expect(htmlTableRows('<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2<br>3</td></tr></table>'))
    .toEqual([['A', 'B'], ['1', '2\n3']])
})
test('excel-like html with style and colspan', () => {
  const html = '<html><head><style>td{mso-number-format:"\\@"}</style></head><body><table><tr><td colspan="2">見出し</td><td>C</td></tr><tr><td>1</td><td>2</td><td>3</td></tr></table></body></html>'
  expect(htmlTableRows(html)).toEqual([['見出し', '', 'C'], ['1', '2', '3']])
})
test('html without a table, or a 1x1 table, is null', () => {
  expect(htmlTableRows('<p>hello</p>')).toBeNull()
  expect(htmlTableRows('<table><tr><td>x</td></tr></table>')).toBeNull()
})
test('nested table: only outer rows, nested text becomes the cell text', () => {
  const html = '<table><tr><td>A</td><td><table><tr><td>x</td><td>y</td></tr></table></td></tr><tr><td>1</td><td>2</td></tr></table>'
  expect(htmlTableRows(html)).toEqual([['A', 'x y'], ['1', '2']])
})
test('rowspan inserts empty cells into following rows so columns do not shift', () => {
  const html = '<table><tr><td rowspan="2">A</td><td>B</td></tr><tr><td>C</td></tr><tr><td>D</td><td>E</td></tr></table>'
  expect(htmlTableRows(html)).toEqual([['A', 'B'], ['', 'C'], ['D', 'E']])
})
test('source indentation and whitespace runs are collapsed', () => {
  const html = '<table>\n  <tr>\n    <td>\n      hello\n      world\n    </td>\n    <td>a<br>\n   b</td>\n  </tr>\n  <tr><td>1</td><td>2</td></tr>\n</table>'
  expect(htmlTableRows(html)).toEqual([['hello world', 'a\nb'], ['1', '2']])
})
test('ragged rows are padded', () => {
  expect(htmlTableRows('<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>')).toEqual([['a', 'b'], ['c', '']])
})
test('scripts in the html are not executed', () => {
  const w = window as unknown as { __x?: number }
  htmlTableRows('<table><tr><td>a<script>window.__x=1</script></td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>')
  expect(w.__x).toBeUndefined()
})
test('tableOf prefers html over text', () => {
  const item = { id: 301, contentHash: 'x', kind: 'text', text: 'A\tB\n1\t2', html: '<table><tr><td>X</td><td>Y</td></tr><tr><td>1</td><td>2</td></tr></table>' } as Item
  expect(tableOf(item)).toEqual({ format: 'html', rows: [['X', 'Y'], ['1', '2']] })
})
test('tableOf falls back to text and ignores non-text kinds', () => {
  expect(tableOf({ id: 302, contentHash: 'x', kind: 'text', text: 'A\tB\n1\t2', html: null } as Item)!.format).toBe('tsv')
  expect(tableOf({ id: 303, contentHash: 'x', kind: 'url', text: 'https://a,b', html: null } as Item)).toBeNull()
})

const wrap = (cell: string): string => `<table><tr><td>${cell}</td><td>z</td></tr><tr><td>1</td><td>2</td></tr></table>`
test('block children inside a cell are separated by newlines', () => {
  expect(htmlTableRows(wrap('<p>a</p><p>b</p>'))![0][0]).toBe('a\nb')
  expect(htmlTableRows(wrap('<div>a</div><div>b</div>'))![0][0]).toBe('a\nb')
  expect(htmlTableRows(wrap('<ul><li>a</li><li>b</li></ul>'))![0][0]).toBe('a\nb')
  expect(htmlTableRows(wrap('<p>a</p>'))![0][0]).toBe('a')
})
test('inline elements keep source spacing', () => {
  expect(htmlTableRows(wrap('<span>a</span><span>b</span>'))![0][0]).toBe('ab')
  expect(htmlTableRows(wrap('<span>a</span> <span>b</span>'))![0][0]).toBe('a b')
})
test('rows without cells are skipped and do not count toward the minimum', () => {
  expect(htmlTableRows('<table><tr></tr><tr><td>a</td><td>b</td></tr></table>')).toBeNull()
  expect(htmlTableRows('<table><tr><td>a</td><td>b</td></tr><tr></tr><tr><td>c</td><td>d</td></tr></table>')).toEqual([['a', 'b'], ['c', 'd']])
})
test('a rowspan to the right survives a row that ends early', () => {
  const html = '<table><tr><td>a</td><td>b</td><td rowspan="3">c</td></tr><tr><td>d</td></tr><tr><td>e</td><td>f</td></tr><tr><td>g</td><td>h</td><td>i</td></tr></table>'
  expect(htmlTableRows(html)).toEqual([['a', 'b', 'c'], ['d', '', ''], ['e', 'f', ''], ['g', 'h', 'i']])
})

test('a 250k-row html table does not overflow the stack', () => {
  const html = '<table>' + '<tr><td>a</td><td>b</td></tr>'.repeat(250_000) + '</table>'
  expect(htmlTableRows(html)!.length).toBe(250_000)
}, 60_000)
test('tableOf returns null instead of throwing when parsing blows up', async () => {
  const mod = await import('../../src/renderer/lib/tableOf')
  const bad = { id: 304, contentHash: 'h', kind: 'text', text: 'a,b\n1,2', get html(): string { throw new Error('boom') } } as unknown as Item
  expect(mod.tableOf(bad)).toBeNull()
})

function textItem(over: Partial<Item>): Item {
  return {
    id: 100, kind: 'text', category: 'text', title: 't', text: 'a\tb\n1\t2', html: null, rtf: null, lang: null,
    imagePath: null, thumbPath: null, width: null, height: null, filePaths: null, filesMissing: false,
    contentHash: 'c', createdAt: 0, lastUsedAt: 0, isSnippet: false, isPinned: false, folderId: null, ...over
  }
}
test('tableOf does not re-parse the same id:contentHash', () => {
  const html = '<table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table>'
  const spy = vi.spyOn(DOMParser.prototype, 'parseFromString')
  expect(tableOf(textItem({ id: 201, html }))!.format).toBe('html')
  expect(tableOf({ ...textItem({ id: 201, html }) })!.format).toBe('html') // fresh object, same id:hash
  expect(spy).toHaveBeenCalledTimes(1)
  spy.mockRestore()
})
test('html without <table is not handed to DOMParser', () => {
  const spy = vi.spyOn(DOMParser.prototype, 'parseFromString')
  expect(tableOf(textItem({ id: 202, html: '<p>hi</p>', text: 'plain' }))).toBeNull()
  expect(spy).not.toHaveBeenCalled()
  spy.mockRestore()
})
test('content over 256 KB gets no mark, but the menu still parses it', () => {
  const big = 'a\tb\n' + '1\t2\n'.repeat(100_000) // ~400 KB
  const it = textItem({ id: 203, text: big })
  expect(tableOf(it, { forMark: true })).toBeNull()
  expect(tableOf(it)!.format).toBe('tsv')
})
