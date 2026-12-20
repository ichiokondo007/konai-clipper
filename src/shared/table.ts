// 表の読み取り（Markdown / TSV / CSV）と書き出し（Markdown / CSV / TSV）。DOM 非依存。

export type TableFormat = 'markdown' | 'csv' | 'tsv' | 'html'
export type OutputFormat = 'markdown' | 'csv' | 'tsv'
export interface ParsedTable { format: TableFormat; rows: string[][] }

// ---- display width ----

// East Asian Wide / Fullwidth ranges (code points).
const WIDE: Array<[number, number]> = [
  [0x1100, 0x115f], [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff],
  [0xa000, 0xa4cf], [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe30, 0xfe6f],
  [0xff01, 0xff60], [0xffe0, 0xffe6], [0x231a, 0x231b], [0x23e9, 0x23f3], [0x2600, 0x27bf], [0x2b50, 0x2b50], [0x2b55, 0x2b55], [0x1f300, 0x1faff], [0x20000, 0x3fffd]
]
// Zero-width: combining marks, variation selectors, zero-width space/joiners.
const ZERO: Array<[number, number]> = [
  [0x0300, 0x036f], [0x200b, 0x200f], [0x20d0, 0x20ff], [0x3099, 0x309a], [0xfe00, 0xfe0f], [0xfe20, 0xfe2f]
]
const inRanges = (cp: number, r: Array<[number, number]>): boolean => r.some(([a, b]) => cp >= a && cp <= b)

/** Terminal-style width: Wide/Fullwidth = 2, combining marks/joiners = 0, everything else = 1. Iterates by code point. */
export function displayWidth(s: string): number {
  let w = 0
  for (const ch of s) {
    const cp = ch.codePointAt(0)!
    w += inRanges(cp, ZERO) ? 0 : inRanges(cp, WIDE) ? 2 : 1
  }
  return w
}

// ---- helpers ----

const lines = (text: string): string[] => text.split(/\r\n|\r|\n/)

function pad(rows: string[][]): string[][] {
  let n = 0
  for (const r of rows) if (r.length > n) n = r.length
  return rows.map((r) => (r.length < n ? [...r, ...Array<string>(n - r.length).fill('')] : r))
}

/** Splits text into blank-line separated paragraphs of lines (blank = empty or whitespace only). */
function paragraphs(text: string): string[][] {
  const out: string[][] = []
  let cur: string[] = []
  for (const l of lines(text)) {
    if (l.trim() === '') { if (cur.length) out.push(cur); cur = [] } else cur.push(l)
  }
  if (cur.length) out.push(cur)
  return out
}

// ---- Markdown ----

const UNESCAPED_PIPE = /(?<!\\)\|/
const SEP_CELL = /^\s*:?-+:?\s*$/ // GFM allows 1+ dashes (brief said 3+, but `|:--|--:|` must parse)

function splitMdRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (/(?<!\\)\|$/.test(s)) s = s.slice(0, -1)
  return s.split(UNESCAPED_PIPE)
}
const mdCell = (c: string): string => c.trim().replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n')

function parseMarkdown(text: string): string[][] | null {
  const ls = lines(text)
  for (let i = 0; i + 1 < ls.length; i++) {
    if (!ls[i].includes('|') || !ls[i + 1].includes('|')) continue
    const sep = splitMdRow(ls[i + 1])
    const head = splitMdRow(ls[i])
    if (sep.length < 2 || head.length < 2 || !sep.every((c) => SEP_CELL.test(c))) continue
    const rows = [head.map(mdCell)]
    for (let j = i + 2; j < ls.length && ls[j].trim() !== '' && ls[j].includes('|'); j++) rows.push(splitMdRow(ls[j]).map(mdCell))
    if (rows.length < 2) continue
    return pad(rows)
  }
  return null
}

// ---- TSV / CSV ----

function parseTsvParagraph(p: string[]): string[][] | null {
  const rows = p.map((l) => l.split('\t'))
  const n = rows[0].length
  return rows.length >= 2 && n >= 2 && rows.every((r) => r.length === n) ? rows : null
}

/** RFC 4180 reader. Returns groups of records; a blank line outside quotes ends a group. */
function readCsvGroups(text: string): CsvGroup[] {
  const groups: CsvGroup[] = []
  let commas = 0 // unquoted separator commas in the current group
  let spaced = 0 // ... of which are followed by a space
  let group: string[][] = []
  let record: string[] = []
  let field = ''
  let quoted = false // inside quotes
  let started = false // current record has any content
  let sawQuote = false // current field was quoted
  const flush = (): void => {
    if (group.length) groups.push({ records: group, commas, spaced })
    group = []; commas = 0; spaced = 0
  }
  const endRecord = (): void => {
    if (record.length === 0 && !sawQuote && field.trim() === '') {
      flush()
    } else {
      record.push(field)
      group.push(record)
    }
    record = []; field = ''; started = false; sawQuote = false
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else quoted = false
      } else field += c
    } else if (c === '"' && field === '' && isFieldStart(text, i)) {
      quoted = true; started = true; sawQuote = true
    } else if (c === ',') {
      record.push(field); field = ''; started = true; sawQuote = false
      commas++
      if (text[i + 1] === ' ') spaced++
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i++
      endRecord()
    } else { field += c; started = true }
  }
  if (started || record.length) endRecord()
  flush()
  return groups
}
// A quote opens a quoted field only at the start of a field (after start, a comma or a line break).
function isFieldStart(text: string, i: number): boolean {
  const p = text[i - 1]
  return i === 0 || p === ',' || p === '\n' || p === '\r'
}

interface CsvGroup { records: string[][]; commas: number; spaced: number }

function parseCsvGroup({ records: g, commas, spaced }: CsvGroup): string[][] | null {
  // Prose like "Hello, world" has only ", " separators; a missed table beats a wrong one.
  if (commas > 0 && commas === spaced) return null
  const n = g[0].length
  return g.length >= 2 && n >= 2 && g.every((r) => r.length === n) ? g : null
}

/** Reads the first table (Markdown, then TSV, then CSV) found in text. HTML is not handled here. */
export function parseTextTable(text: string): ParsedTable | null {
  const md = parseMarkdown(text)
  if (md) return { format: 'markdown', rows: md }
  for (const p of paragraphs(text)) {
    const rows = parseTsvParagraph(p)
    if (rows) return { format: 'tsv', rows }
  }
  for (const g of readCsvGroups(text)) {
    const rows = parseCsvGroup(g)
    if (rows) return { format: 'csv', rows }
  }
  return null
}

// ---- output ----

export function formatTable(rows: string[][], to: OutputFormat): string {
  const grid = pad(rows)
  if (to === 'csv') {
    const q = (c: string): string => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)
    return grid.map((r) => r.map(q).join(',')).join('\r\n')
  }
  if (to === 'tsv') {
    return grid.map((r) => r.map((c) => c.replace(/\r\n|[\t\r\n]/g, ' ')).join('\t')).join('\n')
  }
  const esc = grid.map((r) => r.map((c) => c.replace(/\|/g, '\\|').replace(/\r\n|\r|\n/g, '<br>')))
  const n = esc[0]?.length ?? 0
  const widths = new Array<number>(n).fill(3)
  for (const r of esc) for (let i = 0; i < n; i++) widths[i] = Math.max(widths[i], displayWidth(r[i]))
  const line = (r: string[]): string => `| ${r.map((c, i) => c + ' '.repeat(widths[i] - displayWidth(c))).join(' | ')} |`
  const sep = widths.map((w) => '-'.repeat(w))
  const out = [line(esc[0] ?? []), line(sep)]
  for (let i = 1; i < esc.length; i++) out.push(line(esc[i]))
  return out.join('\n')
}
