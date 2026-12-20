import { test, expect } from 'vitest'
import { parseTextTable, formatTable, displayWidth } from '../../src/shared/table'

test('markdown table round-trips to rows', () => {
  const t = parseTextTable('| 名前 | 数 |\n|---|:---:|\n| a\\|b | 1 |\n| c | 2<br>3 |')
  expect(t).toEqual({ format: 'markdown', rows: [['名前', '数'], ['a|b', '1'], ['c', '2\n3']] })
})
test('parseTable picks the first table inside prose', () => {
  const md = '以下が結果です。\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n補足です。\n\n| X | Y |\n|---|---|\n| 9 | 9 |'
  expect(parseTextTable(md)!.rows).toEqual([['A', 'B'], ['1', '2']])
})
test('tsv from a spreadsheet', () => {
  expect(parseTextTable('a\tb\tc\n1\t2\t3\n')).toEqual({ format: 'tsv', rows: [['a', 'b', 'c'], ['1', '2', '3']] })
})
test('csv quoted fields', () => {
  const t = parseTextTable('name,memo\n"Tanaka, T","line1\nline2"\n"say ""hi""",x')
  expect(t).toEqual({ format: 'csv', rows: [['name', 'memo'], ['Tanaka, T', 'line1\nline2'], ['say "hi"', 'x']] })
})
test('ragged rows are padded', () => {
  expect(parseTextTable('| a | b | c |\n|---|---|---|\n| 1 |')!.rows).toEqual([['a', 'b', 'c'], ['1', '', '']])
})
test.each(['Hello, world', 'a,b', 'これは、文章です。\nそして、続きです。と、思う', 'just text', '| only | header |'])(
  'prose with commas is not a table: %j', (s) => expect(parseTextTable(s)).toBeNull())
test('displayWidth counts fullwidth as 2', () => {
  expect(displayWidth('abc')).toBe(3)
  expect(displayWidth('東京都')).toBe(6)
  expect(displayWidth('Ｔｏ')).toBe(4)
})
test('markdown pads by display width', () => {
  expect(formatTable([['都市', 'n'], ['東京都', '1'], ['NY', '22']], 'markdown')).toBe(
    '| 都市   | n   |\n| ------ | --- |\n| 東京都 | 1   |\n| NY     | 22  |'
  )
})
test('markdown escapes pipes and newlines', () => {
  expect(formatTable([['h'], ['a|b\nc']], 'markdown')).toBe('| h         |\n| --------- |\n| a\\|b<br>c |')
})
test('csv quotes only when needed and uses CRLF', () => {
  expect(formatTable([['a', 'b,c'], ['say "hi"', 'x\ny']], 'csv')).toBe('a,"b,c"\r\n"say ""hi""","x\ny"')
})
test('tsv replaces tabs and newlines in cells with a space', () => {
  expect(formatTable([['a\tb', 'c\nd'], ['1', '2']], 'tsv')).toBe('a b\tc d\n1\t2')
})
test('round trip markdown -> csv -> markdown keeps cells', () => {
  const rows = [['名前', 'メモ'], ['a,b', 'x"y']]
  const csv = parseTextTable(formatTable(rows, 'csv'))!
  expect(csv.rows).toEqual(rows)
})

// additional cases
test('markdown rows without leading/trailing pipes', () => {
  expect(parseTextTable('a | b\n--- | ---\n1 | 2\n3 | 4')).toEqual({
    format: 'markdown', rows: [['a', 'b'], ['1', '2'], ['3', '4']]
  })
})
test('markdown alignment row', () => {
  expect(parseTextTable('| a | b |\n|:--|--:|\n| 1 | 2 |')).toEqual({ format: 'markdown', rows: [['a', 'b'], ['1', '2']] })
})
test('csv with CRLF line endings', () => {
  expect(parseTextTable('a,b\r\n1,2\r\n3,4\r\n')).toEqual({ format: 'csv', rows: [['a', 'b'], ['1', '2'], ['3', '4']] })
})
test('tsv with a trailing empty column', () => {
  expect(parseTextTable('a\tb\t\n1\t2\t\n')).toEqual({ format: 'tsv', rows: [['a', 'b', ''], ['1', '2', '']] })
})
test('tsv wins over csv when both could apply', () => {
  expect(parseTextTable('a,x\tb\n1\t2')!.format).toBe('tsv')
})
test('comma-less single-column text is not a table', () => {
  expect(parseTextTable('a\nb\nc')).toBeNull()
  expect(parseTextTable('')).toBeNull()
})
test('displayWidth treats combining marks as 0 and iterates by code point', () => {
  expect(displayWidth('é')).toBe(1)
  expect(displayWidth('𠮷')).toBe(2)
  expect(displayWidth('ｱ')).toBe(1)
})

// review fixes
test.each(['Hello, world\nfoo, bar', 'I went there, and then\nwe ate, and slept', 'name, age\nTaro, 20'])(
  'comma-space prose is not csv: %j', (s) => expect(parseTextTable(s)).toBeNull())
test('compact csv still parses', () => {
  expect(parseTextTable('a,b\n1,2')).toEqual({ format: 'csv', rows: [['a', 'b'], ['1', '2']] })
})
test('comma-space inside quotes does not block csv', () => {
  expect(parseTextTable('"a, b",c\n1,2')).toEqual({ format: 'csv', rows: [['a, b', 'c'], ['1', '2']] })
})
test('whitespace-only lines separate paragraphs', () => {
  expect(parseTextTable('intro\n  \na\tb\n1\t2')!.rows).toEqual([['a', 'b'], ['1', '2']])
  expect(parseTextTable('hi there\n \t \na,b\n1,2')!.rows).toEqual([['a', 'b'], ['1', '2']])
})
test('emoji count as width 2', () => {
  expect(displayWidth('⭐')).toBe(2)
  expect(displayWidth('✅')).toBe(2)
  expect(displayWidth('🚀')).toBe(2)
})

// ---- large inputs (no argument spreads over row arrays) ----
test('250k-row markdown parses without overflowing the stack', () => {
  const body = Array.from({ length: 250_000 }, (_, i) => `| ${i} | x |`).join('\n')
  const t = parseTextTable('| a | b |\n|---|---|\n' + body)
  expect(t!.rows.length).toBe(250_001)
})
test('formatTable handles 250k rows in every format', () => {
  const rows = Array.from({ length: 250_000 }, (_, i) => [String(i), 'x'])
  for (const f of ['markdown', 'csv', 'tsv'] as const) expect(() => formatTable(rows, f)).not.toThrow()
})
