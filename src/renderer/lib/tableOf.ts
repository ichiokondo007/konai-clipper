import type { Item } from '@shared/types'
import { parseTextTable, type ParsedTable } from '@shared/table'
import { htmlTableRows } from './htmlTable'

/** カードが表として読めるなら行データを返す（HTML の表を優先、無ければプレーンテキスト）。 */
export function tableOf(item: Item): ParsedTable | null {
  try {
    if (item.kind !== 'text' && item.kind !== 'code') return null
    if (item.html) {
      const rows = htmlTableRows(item.html)
      if (rows) return { format: 'html', rows }
    }
    return parseTextTable(item.text ?? '')
  } catch (err) {
    if (!warned) { warned = true; console.error('tableOf failed', err) }
    return null
  }
}
let warned = false
