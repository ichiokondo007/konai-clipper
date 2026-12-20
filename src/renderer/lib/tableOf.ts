import type { Item } from '@shared/types'
import { parseTextTable, type ParsedTable } from '@shared/table'
import { htmlTableRows } from './htmlTable'

/** カードの「表」印だけは、これより大きい内容を読まない（メニューからの変換は大きくても読む）。 */
export const MARK_MAX_CHARS = 256 * 1024
const CACHE_MAX = 500

// 検索のたびに Item オブジェクトが作り直されるので、id:contentHash をキーに結果を覚える（LRU）。
const cache = new Map<string, ParsedTable | null>()
let warned = false

function parse(item: Item): ParsedTable | null {
  if (item.kind !== 'text' && item.kind !== 'code') return null
  if (item.html && /<table/i.test(item.html)) {
    const rows = htmlTableRows(item.html)
    if (rows) return { format: 'html', rows }
  }
  return parseTextTable(item.text ?? '')
}

/**
 * カードが表として読めるなら行データを返す（HTML の表を優先、無ければプレーンテキスト）。
 * forMark: カードの印用。巨大な内容は読まずに null（キャッシュ済みならその結果）。
 */
export function tableOf(item: Item, opts: { forMark?: boolean } = {}): ParsedTable | null {
  try {
    const key = `${item.id}:${item.contentHash}`
    if (cache.has(key)) {
      const hit = cache.get(key)!
      cache.delete(key)
      cache.set(key, hit) // 最近使った順に
      return hit
    }
    if (opts.forMark && (item.text?.length ?? 0) + (item.html?.length ?? 0) > MARK_MAX_CHARS) return null
    const result = parse(item)
    cache.set(key, result)
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!)
    return result
  } catch (err) {
    if (!warned) { warned = true; console.error('tableOf failed', err) }
    return null
  }
}
