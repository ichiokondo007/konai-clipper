import { expect, test } from 'vitest'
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
  const item = { kind: 'text', text: 'A\tB\n1\t2', html: '<table><tr><td>X</td><td>Y</td></tr><tr><td>1</td><td>2</td></tr></table>' } as Item
  expect(tableOf(item)).toEqual({ format: 'html', rows: [['X', 'Y'], ['1', '2']] })
})
test('tableOf falls back to text and ignores non-text kinds', () => {
  expect(tableOf({ kind: 'text', text: 'A\tB\n1\t2', html: null } as Item)!.format).toBe('tsv')
  expect(tableOf({ kind: 'url', text: 'https://a,b', html: null } as Item)).toBeNull()
})
