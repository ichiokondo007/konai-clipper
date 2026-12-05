import { useCallback, useEffect, useRef, useState } from 'react'
import { CardGrid, useColumns } from './components/CardGrid'
import { Rail } from './components/Rail'
import { SearchBar } from './components/SearchBar'
import { TabBar, type Tab } from './components/TabBar'
import { Toast } from './components/Toast'
import { useItems } from './hooks/useItems'
import { useKeyboard } from './hooks/useKeyboard'

function systemTheme(): 'dark' | 'light' {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export default function App(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('history')
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [, setTick] = useState(0)
  const [deletedId, setDeletedId] = useState<number | null>(null)
  const { items, reload } = useItems(query, tab)
  const columns = useColumns()
  const searchRef = useRef<HTMLInputElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = systemTheme()
    return window.clipper.onThemeChanged((t) => {
      document.documentElement.dataset.theme = t
    })
  }, [])

  useEffect(
    () =>
      window.clipper.onShown(() => {
        setQuery('')
        setSelectedIndex(0)
        searchRef.current?.focus()
        setTick((n) => n + 1) // 「5分前」などの相対時刻を再計算させる
      }),
    []
  )

  useEffect(() => setSelectedIndex(0), [query, tab])
  useEffect(() => setSelectedIndex((i) => Math.min(i, Math.max(items.length - 1, 0))), [items])

  const expireToast = useCallback(() => setDeletedId(null), [])

  const undoDelete = (): void => {
    if (deletedId === null) return
    const id = deletedId
    setDeletedId(null)
    window.clipper
      .restoreItem(id)
      .catch((err) => console.error('restore failed', err))
      .finally(reload)
  }

  useKeyboard({
    itemCount: items.length,
    columns,
    selectedIndex,
    query,
    isSearchFocused: () => document.activeElement === searchRef.current,
    select: setSelectedIndex,
    copyAt: (i) => {
      const item = items[i]
      if (item) window.clipper.copyItem(item.id).catch((err) => console.error('copy failed', err))
    },
    deleteSelected: () => {
      const item = items[selectedIndex]
      if (!item) return
      window.clipper
        .deleteItem(item.id)
        .then(() => setDeletedId(item.id))
        .catch((err) => console.error('delete failed', err))
        .finally(reload)
    },
    focusSearch: () => searchRef.current?.focus(),
    focusGrid: () => gridRef.current?.focus(),
    clearQuery: () => setQuery(''),
    hideWindow: () => window.clipper.hideWindow(),
    nextTab: () => setTab((t) => (t === 'history' ? 'snippets' : 'history'))
  })

  return (
    <div className="flex h-screen flex-col bg-bg text-text">
      <header className="flex items-center gap-3 border-b border-border px-3 py-2">
        <TabBar tab={tab} onChange={setTab} />
        <SearchBar ref={searchRef} value={query} onChange={setQuery} />
      </header>
      <div className="flex min-h-0 flex-1">
        <Rail />
        {items.length === 0 ? (
          <div className="flex flex-1 items-center justify-center text-[13px] text-muted">
            {tab === 'snippets' ? 'スニペットはまだありません' : query ? '見つかりませんでした' : 'まだ何もコピーされていません'}
          </div>
        ) : (
          <CardGrid ref={gridRef} items={items} selectedIndex={selectedIndex} onSelect={setSelectedIndex} columns={columns} />
        )}
      </div>
      <footer className="border-t border-border px-3 py-1.5 text-[11px] text-muted">
        Enter コピー · Space プレビュー · Delete 削除
      </footer>
      {deletedId !== null && <Toast id={deletedId} onUndo={undoDelete} onExpire={expireToast} />}
    </div>
  )
}
