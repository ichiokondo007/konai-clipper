import { useCallback, useEffect, useState } from 'react'
import type { Item } from '@shared/types'
import type { Tab } from '../components/TabBar'

export function useItems(query: string, tab: Tab = 'history'): { items: Item[]; reload: () => void } {
  const [items, setItems] = useState<Item[]>([])
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => window.clipper.onItemsChanged(reload), [reload])

  useEffect(() => {
    let stale = false
    window.clipper
      .search({ text: query, tab, limit: 200 })
      .then((r) => {
        if (!stale) setItems(r)
      })
      .catch((err) => console.error('search failed', err))
    return () => {
      stale = true
    }
  }, [query, tab, version])

  return { items, reload }
}
