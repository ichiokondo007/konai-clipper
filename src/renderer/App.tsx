import { useEffect, useRef, useState } from 'react'
import { CardGrid, useColumns } from './components/CardGrid'
import { Rail } from './components/Rail'
import { SearchBar } from './components/SearchBar'
import { TabBar, type Tab } from './components/TabBar'
import { useItems } from './hooks/useItems'

function systemTheme(): 'dark' | 'light' {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export default function App(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('history')
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const { items } = useItems(query, tab)
  const columns = useColumns()
  const searchRef = useRef<HTMLInputElement>(null)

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
      }),
    []
  )

  useEffect(() => setSelectedIndex(0), [query, tab])
  useEffect(() => setSelectedIndex((i) => Math.min(i, Math.max(items.length - 1, 0))), [items])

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
          <CardGrid items={items} selectedIndex={selectedIndex} onSelect={setSelectedIndex} columns={columns} />
        )}
      </div>
      <footer className="border-t border-border px-3 py-1.5 text-[11px] text-muted">
        Enter コピー · Space プレビュー · Delete 削除
      </footer>
    </div>
  )
}
