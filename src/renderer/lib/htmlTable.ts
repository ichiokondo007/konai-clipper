// HTML 文字列 → 行データ。DOMParser で読むだけで、生きた document には挿入しない（スクリプトは実行されない）。

const BR = '\u0000' // <br> の目印（ソース上の改行と区別する）
const BLOCK = '\u0001' // ブロック要素の境目の目印（連続・先頭・末尾は 1 つ／無しにまとめる）
const BLOCK_TAGS = /^(p|div|li|ul|ol|pre|blockquote|h[1-6]|dl|dt|dd|section|article|header|footer|hr)$/

function cellText(node: Node): string {
  let out = ''
  node.childNodes.forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE) out += n.textContent ?? ''
    else if (n.nodeType === Node.ELEMENT_NODE) {
      const tag = (n as Element).tagName.toLowerCase()
      if (tag === 'br') out += BR
      else if (tag !== 'script' && tag !== 'style') {
        const b = BLOCK_TAGS.test(tag) ? BLOCK : ''
        out += b + cellText(n) + b + (/^(td|th|tr)$/.test(tag) ? ' ' : '') // 入れ子の表のセルがくっつかないように
      }
    }
  })
  return out
}

// 空白（ソース上の改行を含む）の連なりは 1 つの空白に。<br> だけが改行になる。
const clean = (s: string): string =>
  s.replace(/\s+/g, ' ')
    .replace(/ ?([\u0000\u0001]) ?/g, '$1')
    .replace(/\u0001*\u0000\u0001*/g, BR) // <br> の隣のブロック境目は不要
    .replace(/\u0001+/g, BR)
    .split(BR).map((l) => l.trim()).join('\n').replace(/^\n+|\n+$/g, '').trim()

const span = (el: Element, attr: string): number => {
  const n = parseInt(el.getAttribute(attr) ?? '1', 10)
  return Number.isFinite(n) && n > 1 ? Math.min(n, 1000) : 1
}

/** 最初の（最上位の）<table> を読む。2 行 × 2 列以上でなければ null。 */
export function htmlTableRows(html: string): string[][] | null {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const table = doc.querySelector('table')
  if (!table) return null
  const trs = Array.from(table.querySelectorAll('tr')).filter((tr) => tr.closest('table') === table)
  const pending: number[] = [] // 列ごとの、rowspan で残っている行数
  const rows: string[][] = []
  for (const tr of trs) {
    const cells = Array.from(tr.children).filter((c) => /^(td|th)$/i.test(c.tagName))
    if (cells.length === 0 && !pending.some((v) => v > 0)) continue
    const row: string[] = []
    const fillSpans = (): void => { while (pending[row.length] > 0) { pending[row.length]--; row.push('') } }
    for (const cell of cells) {
      fillSpans()
      const col = row.length
      const cs = span(cell, 'colspan')
      const rs = span(cell, 'rowspan')
      row.push(clean(cellText(cell)))
      for (let i = 1; i < cs; i++) row.push('')
      if (rs > 1) for (let i = 0; i < cs; i++) pending[col + i] = rs - 1
    }
    // 行が先に終わっても、右側に残っている rowspan を落とさない
    const last = pending.reduce((m, v, i) => (v > 0 ? i : m), -1)
    while (row.length <= last) { if (pending[row.length] > 0) pending[row.length]--; row.push('') }
    rows.push(row)
  }
  let n = 0
  for (const r of rows) if (r.length > n) n = r.length
  if (rows.length < 2 || n < 2) return null
  return rows.map((r) => (r.length < n ? [...r, ...Array<string>(n - r.length).fill('')] : r))
}
