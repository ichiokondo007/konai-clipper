import { useCallback, useEffect, useState } from 'react'
import type { Category, CategoryCounts, FolderFilter, Item } from '@shared/types'
import type { Tab } from '../components/TabBar'

export function useItems(
  query: string,
  tab: Tab = 'history',
  category: Category | null = null,
  folder: FolderFilter | null = null
): { items: Item[]; counts: CategoryCounts | null; reload: () => void } {
  const [items, setItems] = useState<Item[]>([])
  const [counts, setCounts] = useState<CategoryCounts | null>(null)
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => window.clipper.onItemsChanged(reload), [reload])

  // 区分はスニペットタブだけの絞り込み
  const folderFilter = tab === 'snippets' ? folder : null
  useEffect(() => {
    let stale = false
    window.clipper
      .search({ text: query, tab, limit: 200, ...(category ? { category } : {}), ...(folderFilter !== null ? { folder: folderFilter } : {}) })
      .then((r) => {
        if (!stale) setItems(r)
      })
      .catch((err) => console.error('search failed', err))
    return () => {
      stale = true
    }
  }, [query, tab, category, folderFilter, version])

  // 件数は検索語に左右されない。タブか一覧の更新（version）のときだけ取り直す
  useEffect(() => {
    let stale = false
    window.clipper
      .countByCategory(tab)
      .then((c) => {
        if (!stale) setCounts(c)
      })
      .catch((err) => console.error('count failed', err))
    return () => {
      stale = true
    }
  }, [tab, version])

  return { items, counts, reload }
}
