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

interface Lines { lines: string[]; starts: number[] }
/** Splits into lines and remembers each line's character offset (for choosing the earliest table). */
function splitLines(text: string): Lines {
  const lines: string[] = []
  const starts: number[] = []
  let from = 0
  for (const m of text.matchAll(/\r\n|\r|\n/g)) {
    lines.push(text.slice(from, m.index)); starts.push(from)
    from = m.index! + m[0].length
  }
  lines.push(text.slice(from)); starts.push(from)
  return { lines, starts }
}

function pad(rows: string[][]): string[][] {
  let n = 0
  for (const r of rows) if (r.length > n) n = r.length
  return rows.map((r) => (r.length < n ? [...r, ...Array<string>(n - r.length).fill('')] : r))
}

interface Para { lines: string[]; start: number }
/** Splits into blank-line separated paragraphs (blank = empty or whitespace only); start = character offset. */
function paragraphs({ lines: ls, starts }: Lines): Para[] {
  const out: Para[] = []
  let cur: string[] = []
  let at = 0
  ls.forEach((l, i) => {
    if (l.trim() === '') { if (cur.length) out.push({ lines: cur, start: at }); cur = [] } else { if (!cur.length) at = starts[i]; cur.push(l) }
  })
  if (cur.length) out.push({ lines: cur, start: at })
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

interface Found { rows: string[][]; start: number }

function parseMarkdown({ lines: ls, starts }: Lines): Found | null {
  for (let i = 0; i + 1 < ls.length; i++) {
    if (!ls[i].includes('|') || !ls[i + 1].includes('|')) continue
    const sep = splitMdRow(ls[i + 1])
    const head = splitMdRow(ls[i])
    if (sep.length < 2 || head.length < 2 || !sep.every((c) => SEP_CELL.test(c))) continue
    // A table written with leading pipes ends at the first line that doesn't start with one (prose containing "|" isn't a row).
    const leading = ls[i].trim().startsWith('|')
    const rows = [head.map(mdCell)]
    for (let j = i + 2; j < ls.length && ls[j].trim() !== '' && ls[j].includes('|') && (!leading || ls[j].trimStart().startsWith('|')); j++) rows.push(splitMdRow(ls[j]).map(mdCell))
    if (rows.length < 2) continue
    return { rows: pad(rows), start: starts[i] }
  }
  return null
}

// ---- TSV / CSV ----

function parseTsvParagraph(p: string[]): string[][] | null {
  const rows = p.map((l) => l.split('\t'))
  const n = rows[0].length
  return rows.length >= 2 && n >= 2 && rows.every((r) => r.length === n) && !hasEmptyColumn(rows) ? rows : null
}

/**
 * A column that is empty in every row means indentation or ragged code (tab-indented Makefile/Go lines), not a table.
 * The last column is exempt: spreadsheets export a trailing empty column (`a\tb\t`).
 */
function hasEmptyColumn(rows: string[][]): boolean {
  for (let j = 0; j < rows[0].length - 1; j++) if (rows.every((r) => r[j] === '')) return true
  return false
}

/**
 * Strict RFC 4180 reader. Returns groups of records; a blank line outside quotes ends a group.
 * A group is marked `bad` (never a table) when a quote appears inside an unquoted field, text follows a closing
 * quote, or a quote is never closed -- that is code/JSON/prose, not CSV.
 */
function readCsvGroups(text: string): CsvGroup[] {
  const groups: CsvGroup[] = []
  let commas = 0 // unquoted separator commas in the current group
  let spaced = 0 // ... of which are followed by a space
  let bad = false
  let group: string[][] = []
  let groupStart = 0
  let recStart = 0
  let record: string[] = []
  let field = ''
  let quoted = false // inside quotes
  let closed = false // a quoted field just ended; only , or a line break may follow
  let started = false // current record has any content
  let sawQuote = false // current field was quoted
  const flush = (): void => {
    if (group.length) groups.push({ records: group, commas, spaced, bad, start: groupStart })
    group = []; commas = 0; spaced = 0; bad = false
  }
  const endRecord = (): void => {
    if (record.length === 0 && !sawQuote && field.trim() === '') {
      flush()
    } else {
      record.push(field)
      if (group.length === 0) groupStart = recStart
      group.push(record)
    }
    record = []; field = ''; started = false; sawQuote = false; closed = false
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (!started && !quoted && record.length === 0 && field === '') recStart = i
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else { quoted = false; closed = true }
      } else field += c
    } else if (closed && c !== ',' && c !== '\r' && c !== '\n') {
      bad = true; field += c // text after a closing quote
    } else if (c === '"') {
      if (field === '' && !sawQuote && isFieldStart(text, i)) { quoted = true; started = true; sawQuote = true } else { bad = true; field += c }
    } else if (c === ',') {
      record.push(field); field = ''; started = true; sawQuote = false; closed = false
      commas++
      if (text[i + 1] === ' ') spaced++
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i++
      endRecord()
    } else { field += c; started = true }
  }
  if (quoted) bad = true // unclosed quote
  if (started || record.length) endRecord()
  flush()
  return groups
}
// A quote opens a quoted field only at the start of a field (after start, a comma or a line break).
function isFieldStart(text: string, i: number): boolean {
  const p = text[i - 1]
  return i === 0 || p === ',' || p === '\n' || p === '\r'
}

interface CsvGroup { records: string[][]; commas: number; spaced: number; bad: boolean; start: number }

const CODE_KEYWORD = /^\s*(import|from|export|const|let|var|def|class|function|return|package|using|public|private|static|#include|#define)\s/
const unbalanced = (c: string): boolean => {
  let d = 0
  for (const ch of c) {
    if (ch === '(' || ch === '{' || ch === '[') d++
    else if (ch === ')' || ch === '}' || ch === ']') { d--; if (d < 0) return true }
  }
  return d !== 0
}
/** Code, not data: more than half of the rows start with a language keyword or contain a cell with unbalanced brackets. */
function looksLikeCode(rows: string[][]): boolean {
  let hits = 0
  for (const r of rows) if (CODE_KEYWORD.test(r[0]) || r.some(unbalanced)) hits++
  return hits * 2 > rows.length
}

function parseCsvGroup({ records: g, commas, spaced, bad }: CsvGroup): string[][] | null {
  if (bad) return null
  // Prose like "Hello, world" has only ", " separators; a missed table beats a wrong one.
  if (commas > 0 && commas === spaced) return null
  const n = g[0].length
  if (!(g.length >= 2 && n >= 2 && g.every((r) => r.length === n))) return null
  return hasEmptyColumn(g) || looksLikeCode(g) ? null : g
}

/** Reads the first table (the one that starts earliest in the text; Markdown, TSV, CSV on a tie). HTML is not handled here. */
export function parseTextTable(text: string): ParsedTable | null {
  const split = splitLines(text)
  let best: (ParsedTable & { start: number }) | null = null
  const consider = (format: TableFormat, f: Found | null): void => {
    if (f && (!best || f.start < best.start)) best = { format, rows: f.rows, start: f.start }
  }
  consider('markdown', parseMarkdown(split))
  for (const p of paragraphs(split)) {
    const rows = parseTsvParagraph(p.lines)
    if (rows) { consider('tsv', { rows, start: p.start }); break }
  }
  for (const g of readCsvGroups(text)) {
    const rows = parseCsvGroup(g)
    if (rows) { consider('csv', { rows, start: g.start }); break }
  }
  const b = best as (ParsedTable & { start: number }) | null
  return b ? { format: b.format, rows: b.rows } : null
}

// ---- output ----

/** Markdown columns are aligned up to this display width; cells longer than that are left unpadded and don't widen the column, so one huge cell can't bloat every row. */
const MAX_PAD = 40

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
  for (const r of esc) {
    for (let i = 0; i < n; i++) {
      const w = displayWidth(r[i])
      if (w <= MAX_PAD && w > widths[i]) widths[i] = w // cells wider than the cap don't influence alignment
    }
  }
  const line = (r: string[]): string => `| ${r.map((c, i) => c + ' '.repeat(Math.max(0, widths[i] - displayWidth(c)))).join(' | ')} |`
  const sep = widths.map((w) => '-'.repeat(w))
  const out = [line(esc[0] ?? []), line(sep)]
  for (let i = 1; i < esc.length; i++) out.push(line(esc[i]))
  return out.join('\n')
}
