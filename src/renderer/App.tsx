import { useCallback, useEffect, useRef, useState } from 'react'
import { CardGrid, useColumns } from './components/CardGrid'
import { TitleBar } from './components/TitleBar'
import { ResizeGrip } from './components/ResizeGrip'
import { Sidebar } from './components/Sidebar'
import { SearchBar } from './components/SearchBar'
import { TabBar, type Tab } from './components/TabBar'
import { PreviewOverlay } from './components/PreviewOverlay'
import { Toast } from './components/Toast'
import { ContextMenu } from './components/ContextMenu'
import { formatTable, type OutputFormat } from '@shared/table'
import { tableOf } from './lib/tableOf'
import type { Category, Item } from '@shared/types'
import { useItems } from './hooks/useItems'
import { useKeyboard } from './hooks/useKeyboard'

/** 開いたときに選ぶ位置: ピンしていない最初の項目（無ければ先頭） */
function firstUnpinned(items: Item[]): number {
  return Math.max(items.findIndex((i) => !i.isPinned), 0)
}

function systemTheme(): 'dark' | 'light' {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export default function App(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('history')
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [tick, setTick] = useState(0)
  const [deletedId, setDeletedId] = useState<number | null>(null)
  const [previewId, setPreviewId] = useState<number | null>(null)
  // お知らせトースト。id が変わるとタイマーを引き直す
  const [notice, setNotice] = useState<{ id: number; message: string } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; itemId: number } | null>(null)
  const [category, setCategory] = useState<Category | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [infoOpen, setInfoOpen] = useState(true)
  const { items, counts, reload } = useItems(query, tab, category)
  const columns = useColumns()
  const searchRef = useRef<HTMLInputElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  // 開いた直後（ユーザーが何か操作するまで）は、一覧が読み直されても「ピンしていない最初の項目」を選び直す
  const pickOnShow = useRef(true)
  // ピンを切り替えた項目。再読込で位置が変わっても選択が追いかける（ユーザーが次に操作するまで）
  const followId = useRef<number | null>(null)
  useEffect(() => {
    const onUser = (): void => {
      pickOnShow.current = false
      followId.current = null
    }
    window.addEventListener('keydown', onUser, true)
    window.addEventListener('pointerdown', onUser, true)
    return () => {
      window.removeEventListener('keydown', onUser, true)
      window.removeEventListener('pointerdown', onUser, true)
    }
  }, [])
  const selectByUser = useCallback((i: number) => {
    pickOnShow.current = false
    followId.current = null
    setSelectedIndex(i)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = systemTheme()
    return window.clipper.onThemeChanged((t) => {
      document.documentElement.dataset.theme = t
    })
  }, [])

  const sidebarToggled = useRef(false)
  const infoToggled = useRef(false)
  useEffect(() => {
    window.clipper
      .getSettings()
      .then((s) => {
        if (!sidebarToggled.current) setSidebarOpen(s.sidebarOpen)
        if (!infoToggled.current) setInfoOpen(s.infoOpen)
      })
      .catch((err) => console.error('settings failed', err))
  }, [])
  const sidebarOpenRef = useRef(sidebarOpen)
  sidebarOpenRef.current = sidebarOpen
  const toggleSidebar = useCallback(() => {
    sidebarToggled.current = true
    const next = !sidebarOpenRef.current
    sidebarOpenRef.current = next
    setSidebarOpen(next)
    window.clipper.updateUi({ sidebarOpen: next }).catch((err) => console.error('updateUi failed', err))
  }, [])
  const infoOpenRef = useRef(infoOpen)
  infoOpenRef.current = infoOpen
  const toggleInfo = useCallback(() => {
    infoToggled.current = true
    const next = !infoOpenRef.current
    infoOpenRef.current = next
    setInfoOpen(next)
    window.clipper.updateUi({ infoOpen: next }).catch((err) => console.error('updateUi failed', err))
  }, [])

  useEffect(
    () =>
      window.clipper.onShown(() => {
        setQuery('')
        setTab('history')
        setCategory(null) // a leftover filter could make hotkey -> Enter paste the wrong item (kept across tab switches)
        pickOnShow.current = true
        followId.current = null
        setPreviewId(null)
        setMenu(null)
        searchRef.current?.focus()
        setTick((n) => n + 1) // 「5分前」などの相対時刻を再計算させる
      }),
    []
  )

  useEffect(() => {
    setSelectedIndex(0)
    setPreviewId(null)
    setMenu(null)
  }, [query, tab, category])
  useEffect(() => {
    if (pickOnShow.current) setSelectedIndex(firstUnpinned(items))
  }, [items, query, tab, category, tick])
  useEffect(() => {
    if (followId.current === null) return
    const idx = items.findIndex((i) => i.id === followId.current)
    if (idx >= 0) setSelectedIndex(idx)
  }, [items])
  // メニュー対象の項目が一覧から消えたら閉じる
  useEffect(() => {
    if (menu && !items.some((i) => i.id === menu.itemId)) setMenu(null)
  }, [items, menu])
  const closeMenu = useCallback(() => {
    setMenu(null)
    gridRef.current?.focus()
  }, [])
  const showNotice = (message: string): void => setNotice((n) => ({ id: (n?.id ?? 0) + 1, message }))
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
        if (!res.ok) showNotice('元のデータが見つかりません')
      })
      .catch((err) => console.error('copy failed', err))
  }
  const deleteItem = (item: Item): void => {
    window.clipper
      .deleteItem(item.id)
      .then(() => setDeletedId(item.id))
      .catch((err) => console.error('delete failed', err))
      .finally(reload)
  }
  const convertItem = (item: Item, to: OutputFormat): void => {
    let text: string
    try {
      const table = tableOf(item)
      if (!table) return showNotice('表として読み取れませんでした')
      text = formatTable(table.rows, to)
    } catch (err) {
      console.error('convert failed', err)
      return showNotice('表として読み取れませんでした')
    }
    window.clipper
      .copyText(text)
      .then((res) => {
        if (!res.ok) showNotice(res.reason === 'write' ? 'コピーできませんでした' : '表として読み取れませんでした')
      })
      .catch((err) => {
        console.error('convert failed', err)
        showNotice('表として読み取れませんでした')
      })
  }
  const togglePin = (item: Item): void => {
    pickOnShow.current = false
    followId.current = item.id
    window.clipper
      .setItemPinned(item.id, !item.isPinned)
      .catch((err) => console.error('pin failed', err))
      .finally(reload)
  }
  const saveImage = (item: Item): void => {
    window.clipper
      .saveImage(item.id)
      .then((res) => {
        if (!res.ok && !res.canceled) showNotice('保存できませんでした')
      })
      .catch((err) => {
        console.error('save failed', err)
        showNotice('保存できませんでした')
      })
  }
  const menuItem = menu ? items.find((i) => i.id === menu.itemId) : undefined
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
    select: selectByUser,
    copyAt,
    deleteSelected: () => {
      const item = items[selectedIndex]
      if (item) deleteItem(item)
    },
    menuOpen: menu !== null,
    openMenuAtSelection: () => {
      const item = items[selectedIndex]
      const card = gridRef.current?.children[selectedIndex] as HTMLElement | undefined
      if (!item || !card) return
      const r = card.getBoundingClientRect()
      setMenu({ x: r.left + 8, y: r.bottom - 8, itemId: item.id })
    },
    focusSearch: () => searchRef.current?.focus(),
    focusGrid: () => gridRef.current?.focus(),
    clearQuery: () => setQuery(''),
    hideWindow: () => window.clipper.hideWindow(),
    toggleSidebar,
    nextTab: () => setTab((t) => (t === 'history' ? 'snippets' : 'history')),
    togglePinSelected: () => {
      const item = items[selectedIndex]
      if (tab === 'history' && item) togglePin(item)
    },
    snippetSelected: () => {}, // Task 7 でスニペット登録 / 区分の変更につなぐ
    dialogOpen: false // Task 6 でダイアログの表示状態につなぐ
  })

  return (
    <div className="flex h-screen flex-col bg-bg text-text">
      <TitleBar />
      <header className="flex items-center gap-3 border-b border-border px-3 py-2">
        <TabBar tab={tab} onChange={setTab} />
        <SearchBar ref={searchRef} value={query} onChange={setQuery} />
      </header>
      <div className="flex min-h-0 flex-1">
        <Sidebar open={sidebarOpen} counts={counts} selected={category} onSelect={setCategory} onToggle={toggleSidebar} />
        {items.length === 0 ? (
          <div className="flex flex-1 items-center justify-center text-[13px] text-muted">
            {query ? '見つかりませんでした' : category ? 'この種別はありません' : tab === 'snippets' ? 'スニペットはまだありません' : 'まだ何もコピーされていません'}
          </div>
        ) : (
          <CardGrid
            ref={gridRef}
            items={items}
            selectedIndex={selectedIndex}
            onSelect={selectByUser}
            onDelete={deleteItem}
            onCopy={copyAt}
            showPin={tab === 'history'}
            onTogglePin={(i) => togglePin(items[i])}
            columns={columns}
            onContextMenu={(i, e) => {
              e.preventDefault()
              if (previewId !== null) return
              selectByUser(i)
              setMenu({ x: e.clientX, y: e.clientY, itemId: items[i].id })
            }}
          />
        )}
      </div>
      <footer className="border-t border-border px-3 py-1.5 text-[11px] text-muted">
        Enter コピー · Space プレビュー · Delete 削除
      </footer>
      {previewItem && (
        <PreviewOverlay
          item={previewItem}
          hasPrev={items[0] !== previewItem}
          hasNext={items[items.length - 1] !== previewItem}
          infoOpen={infoOpen}
          onToggleInfo={toggleInfo}
          onSave={() => saveImage(previewItem)}
          onClose={closePreview}
          onCopy={() => copyAt(items.indexOf(previewItem))}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
        />
      )}
      {menu && menuItem && (
        <ContextMenu
          key={`${menu.itemId}:${menu.x}:${menu.y}`}
          x={menu.x}
          y={menu.y}
          item={menuItem}
          tab={tab}
          onPreview={() => setPreviewId(menuItem.id)}
          onCopy={() => copyAt(items.indexOf(menuItem))}
          onTogglePin={() => togglePin(menuItem)}
          onConvert={(to) => convertItem(menuItem, to)}
          onDelete={() => deleteItem(menuItem)}
          onClose={closeMenu}
        />
      )}
      {notice !== null && <Toast id={notice.id} message={notice.message} stacked onExpire={expireNotice} />}
      {deletedId !== null && <Toast id={deletedId} onUndo={undoDelete} onExpire={expireToast} />}
      <ResizeGrip />
    </div>
  )
}
