import { useCallback, useEffect, useRef, useState } from 'react'
import { CardGrid, useColumns } from './components/CardGrid'
import { Rail } from './components/Rail'
import { SearchBar } from './components/SearchBar'
import { TabBar, type Tab } from './components/TabBar'
import { PreviewOverlay } from './components/PreviewOverlay'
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
  const [previewId, setPreviewId] = useState<number | null>(null)
  const [notice, setNotice] = useState<number | null>(null) // お知らせトースト（値が変わるとタイマーを引き直す）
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
        setPreviewId(null)
        searchRef.current?.focus()
        setTick((n) => n + 1) // 「5分前」などの相対時刻を再計算させる
      }),
    []
  )

  useEffect(() => {
    setSelectedIndex(0)
    setPreviewId(null)
  }, [query, tab])
  // 表示中の項目は id で固定する。一覧が再読込されても入れ替わらず、消えたら閉じる。
  useEffect(() => {
    if (previewId === null) return
    const idx = items.findIndex((i) => i.id === previewId)
    if (idx < 0) setPreviewId(null)
    else setSelectedIndex(idx)
  }, [items, previewId])
  // ユーザー操作で閉じたときだけグリッドへフォーカスを戻す（onShown などの自動クローズでは検索欄のフォーカスを奪わない）
  const closePreview = (): void => {
    setPreviewId(null)
    gridRef.current?.focus()
  }
  useEffect(() => setSelectedIndex((i) => Math.min(i, Math.max(items.length - 1, 0))), [items])

  const expireToast = useCallback(() => setDeletedId(null), [])
  const expireNotice = useCallback(() => setNotice(null), [])

  const undoDelete = (): void => {
    if (deletedId === null) return
    const id = deletedId
    setDeletedId(null)
    window.clipper
      .restoreItem(id)
      .catch((err) => console.error('restore failed', err))
      .finally(reload)
  }

  const copyAt = (i: number): void => {
    const item = items[i]
    if (!item) return
    window.clipper
      .copyItem(item.id)
      .then((res) => {
        if (!res.ok) setNotice((n) => (n ?? 0) + 1)
      })
      .catch((err) => console.error('copy failed', err))
  }
  const previewItem = items.find((i) => i.id === previewId)
  const step = (delta: -1 | 1): void => {
    const cur = items.findIndex((i) => i.id === previewId)
    const next = items[Math.min(Math.max(cur + delta, 0), items.length - 1)]
    if (cur >= 0 && next) setPreviewId(next.id)
  }

  useKeyboard({
    previewOpen: previewItem !== undefined,
    canOpenPreview: () => {
      const el = document.activeElement
      return items.length > 0 && (el === null || el === document.body || el === gridRef.current)
    },
    togglePreview: () => setPreviewId(items[selectedIndex]?.id ?? null),
    closePreview,
    stepPreview: step,
    itemCount: items.length,
    columns,
    selectedIndex,
    query,
    isSearchFocused: () => document.activeElement === searchRef.current,
    select: setSelectedIndex,
    copyAt,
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
      {previewItem && (
        <PreviewOverlay
          item={previewItem}
          onClose={closePreview}
          onCopy={() => copyAt(items.indexOf(previewItem))}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
        />
      )}
      {notice !== null && <Toast id={notice} message="元のデータが見つかりません" stacked onExpire={expireNotice} />}
      {deletedId !== null && <Toast id={deletedId} onUndo={undoDelete} onExpire={expireToast} />}
    </div>
  )
}
