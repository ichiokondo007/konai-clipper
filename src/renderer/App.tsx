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
import { ConfirmDialog, FOLDER_ERROR_TEXT, NameDialog } from './components/Dialog'
import { FolderPicker } from './components/FolderPicker'
import { SettingsPanel } from './components/SettingsPanel'
import { formatTable, type OutputFormat } from '@shared/table'
import { tableOf } from './lib/tableOf'
import type { Category, Folder, FolderFilter, FolderResult, Item } from '@shared/types'
import { folderPath, normalizeFolderName, subtreeCount, subtreeIds } from '@shared/folder'
import { useItems } from './hooks/useItems'
import { useFolders } from './hooks/useFolders'
import { useKeyboard } from './hooks/useKeyboard'
import { useHotkeyNotice, type HotkeyNotice } from './hooks/useHotkeyNotice'
import { rendererPlatform } from './lib/platform'

const platform = rendererPlatform()
/** 呼び出しキーのお知らせは読んで押せるよう長めに出す */
const HOTKEY_NOTICE_MS = 8000

/** 開いたときに選ぶ位置: ピンしていない最初の項目（無ければ先頭） */
function firstUnpinned(items: Item[]): number {
  return Math.max(items.findIndex((i) => !i.isPinned), 0)
}

/** 開いているアプリ内ダイアログ */
type DialogState =
  | { kind: 'name'; title: string; initial: string; submit: (name: string) => Promise<FolderResult> }
  | { kind: 'confirm'; message: string; confirmLabel: string; onConfirm: () => void }
  | { kind: 'picker'; item: Item; mode: 'register' | 'move' }

/** 元に戻すトースト（削除・スニペット登録で 1 枠）。新しいほうが前のものを置き換える */
interface UndoToast { id: number; message: string; undo: () => void }

function systemTheme(): 'dark' | 'light' {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export default function App(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('history')
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [tick, setTick] = useState(0)
  const [undoToast, setUndoToast] = useState<UndoToast | null>(null)
  const undoSeq = useRef(0)
  const [previewId, setPreviewId] = useState<number | null>(null)
  // お知らせトースト。id が変わるとタイマーを引き直す。action があればボタンを出す
  const [notice, setNotice] = useState<{ id: number; message: string; action?: { label: string; run: () => void }; ms?: number } | null>(
    null
  )
  // 設定画面。ウィンドウを隠して出し直しても開いたまま
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsOpenRef = useRef(settingsOpen)
  settingsOpenRef.current = settingsOpen
  const [menu, setMenu] = useState<{ x: number; y: number; itemId: number } | null>(null)
  const [category, setCategory] = useState<Category | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [infoOpen, setInfoOpen] = useState(true)
  const [folder, setFolder] = useState<FolderFilter | null>(null)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const { items, counts, reload } = useItems(query, tab, category, folder)
  const { folders, counts: folderCounts, reload: reloadFolders } = useFolders()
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
        setFolder(null)
        setDialog(null)
        pickOnShow.current = true
        followId.current = null
        setPreviewId(null)
        setMenu(null)
        if (!settingsOpenRef.current) searchRef.current?.focus()
        setTick((n) => n + 1) // 「5分前」などの相対時刻を再計算させる
      }),
    []
  )

  useEffect(() => {
    setSelectedIndex(0)
    setPreviewId(null)
    setMenu(null)
  }, [query, tab, category, folder])
  useEffect(() => {
    if (pickOnShow.current) setSelectedIndex(firstUnpinned(items))
  }, [items, query, tab, category, folder, tick])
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
  // 設定画面を開く（⚙・Ctrl+,・トレイ・お知らせ）。上に出ているメニュー・プレビュー・ダイアログは閉じる
  const openSettings = useCallback(() => {
    setMenu(null)
    setPreviewId(null)
    setDialog(null)
    setSettingsOpen(true)
  }, [])
  const closeSettings = (): void => {
    setSettingsOpen(false)
    searchRef.current?.focus()
  }
  useEffect(() => window.clipper.onOpenSettings(openSettings), [openSettings])
  const showHotkeyNotice = useCallback(
    (n: HotkeyNotice) =>
      setNotice((cur) => ({ id: (cur?.id ?? 0) + 1, message: n.message, action: { label: n.actionLabel, run: openSettings }, ms: HOTKEY_NOTICE_MS })),
    [openSettings]
  )
  useHotkeyNotice(showHotkeyNotice, platform)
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

  const expireToast = useCallback(() => setUndoToast(null), [])
  const expireNotice = useCallback(() => setNotice(null), [])
  const showUndo = (message: string, undo: () => void): void => {
    undoSeq.current += 1
    setUndoToast({ id: undoSeq.current, message, undo })
  }
  const runNoticeAction = (): void => {
    const run = notice?.action?.run
    setNotice(null)
    run?.()
  }
  const runUndo = (): void => {
    if (undoToast === null) return
    setUndoToast(null)
    undoToast.undo()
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
  // 項目・区分が変わったら一覧と区分の件数を両方読み直す
  const afterOrganize = (): void => {
    reload()
    reloadFolders()
  }
  const deleteItem = (item: Item): void => {
    window.clipper
      .deleteItem(item.id)
      .then(() =>
        showUndo('削除しました', () => {
          window.clipper
            .restoreItem(item.id)
            .catch((err) => console.error('restore failed', err))
            .finally(afterOrganize)
        })
      )
      .catch((err) => console.error('delete failed', err))
      .finally(afterOrganize)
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
      .catch((err) => {
        console.error('pin failed', err)
        showNotice('ピンを切り替えられませんでした')
      })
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
  // 登録画面で作った区分は、useFolders が読み直す前でもトーストの区分名に使えるよう覚えておく
  const pickerCreated = useRef<Folder[]>([])
  const foldersRef = useRef(folders)
  foldersRef.current = folders
  const folderLabel = (folderId: number | null): string => {
    if (folderId === null) return '区分なし'
    const known = [...foldersRef.current, ...pickerCreated.current.filter((c) => !foldersRef.current.some((f) => f.id === c.id))]
    // 区分の一覧が届く前は空にしておく（区分に入っているのに「区分なし」と出さない）
    return folderPath(known, folderId)
  }
  const registerSnippet = (itemId: number, folderId: number | null): void => {
    window.clipper
      .makeSnippet(itemId, folderId)
      .then((u) => {
        if (u === null) return showNotice('登録できませんでした')
        showUndo(`スニペットに登録しました（${folderLabel(folderId)}）`, () => {
          window.clipper
            .undoSnippet(u)
            .catch((err) => {
              console.error('undo snippet failed', err)
              showNotice('元に戻せませんでした')
            })
            .finally(afterOrganize)
        })
      })
      .catch((err) => {
        console.error('make snippet failed', err)
        showNotice('登録できませんでした')
      })
      .finally(afterOrganize)
  }
  const moveSnippet = (itemId: number, folderId: number | null): void => {
    window.clipper
      .moveToFolder(itemId, folderId)
      .then((ok) => {
        if (!ok) showNotice('区分を変更できませんでした')
      })
      .catch((err) => {
        console.error('move to folder failed', err)
        showNotice('区分を変更できませんでした')
      })
      .finally(afterOrganize)
  }
  const unsnippet = (item: Item): void => {
    window.clipper
      .unsnippet(item.id)
      .then(() => showNotice('履歴に戻しました'))
      .catch((err) => {
        console.error('unsnippet failed', err)
        showNotice('履歴に戻せませんでした')
      })
      .finally(afterOrganize)
  }
  // 履歴タブ: スニペットに登録…、スニペットタブ: 区分を変更…
  const openPicker = (item: Item): void => setDialog({ kind: 'picker', item, mode: tab === 'history' ? 'register' : 'move' })
  const pickFolder = (item: Item, mode: 'register' | 'move', folderId: number | null): void => {
    closeDialog()
    if (mode === 'register') registerSnippet(item.id, folderId)
    else moveSnippet(item.id, folderId)
  }
  const createFolderInPicker = async (name: string, parentId: number | null): Promise<FolderResult> => {
    const res = await window.clipper.createFolder(name, parentId)
    if (res.ok) {
      pickerCreated.current.push(res.folder)
      reloadFolders()
    }
    return res
  }
  // カードを区分へドロップ: 履歴の項目は登録、スニペットは区分の変更
  const dropItem = (itemId: number, folderId: number | null): void => {
    const item = items.find((i) => i.id === itemId)
    if (!item) return
    if (item.isSnippet) moveSnippet(item.id, folderId)
    else registerSnippet(item.id, folderId)
  }
  // 履歴タブへ移ると区分の絞り込みは外す（区分はスニペットだけのもの）
  const switchTab = (next: Tab): void => {
    setTab(next)
    if (next === 'history') setFolder(null)
  }
  // 区分を選ぶとスニペットタブへ。選択中の区分をもう一度押すと解除
  const selectFolder = (f: FolderFilter): void => {
    setFolder((cur) => (cur === f ? null : f))
    setTab('snippets')
  }
  // ユーザー操作で閉じたらグリッドへフォーカスを戻す（onShown での自動クローズは検索欄のまま）
  const closeDialog = (): void => {
    setDialog(null)
    gridRef.current?.focus()
  }
  const folderSubmit =
    (call: (name: string) => Promise<FolderResult>) =>
    async (raw: string): Promise<string | null> => {
      const name = normalizeFolderName(raw)
      if (name === null) return FOLDER_ERROR_TEXT.invalid
      const res = await call(name)
      if (!res.ok) return FOLDER_ERROR_TEXT[res.reason]
      reloadFolders()
      return null
    }
  const createFolder = (parentId: number | null): void => {
    const parent = folders.find((f) => f.id === parentId)
    setDialog({
      kind: 'name',
      title: parent ? `「${parent.name}」の中に区分を作成` : '区分を作成',
      initial: '',
      submit: (name) => window.clipper.createFolder(name, parentId)
    })
  }
  const renameFolder = (f: Folder): void =>
    setDialog({ kind: 'name', title: '区分の名前を変更', initial: f.name, submit: (name) => window.clipper.renameFolder(f.id, name) })
  const deleteFolder = (f: Folder): void => {
    const n = folderCounts ? subtreeCount(folders, folderCounts, f.id) : 0
    const removed = subtreeIds(folders, f.id)
    setDialog({
      kind: 'confirm',
      message: `区分『${f.name}』と中の区分を削除します。${n > 0 ? `中のスニペット ${n} 件は『区分なし』に移ります` : ''}`,
      confirmLabel: '削除',
      onConfirm: () => {
        closeDialog()
        setFolder((cur) => (typeof cur === 'number' && removed.includes(cur) ? null : cur))
        window.clipper
          .deleteFolder(f.id)
          .catch((err) => {
            console.error('delete folder failed', err)
            showNotice('区分を削除できませんでした')
          })
          .finally(() => {
            reloadFolders()
            reload()
          })
      }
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
    nextTab: () => switchTab(tab === 'history' ? 'snippets' : 'history'),
    togglePinSelected: () => {
      const item = items[selectedIndex]
      if (tab === 'history' && item) togglePin(item)
    },
    snippetSelected: () => {
      const item = items[selectedIndex]
      if (item) openPicker(item)
    },
    dialogOpen: dialog !== null || settingsOpen,
    openSettings
  })

  return (
    <div className="flex h-screen flex-col bg-bg text-text">
      <TitleBar onOpenSettings={openSettings} />
      <header className="flex items-center gap-3 border-b border-border px-3 py-2">
        <TabBar tab={tab} onChange={switchTab} />
        <SearchBar ref={searchRef} value={query} onChange={setQuery} />
      </header>
      <div className="flex min-h-0 flex-1">
        <Sidebar
          open={sidebarOpen}
          counts={counts}
          selected={category}
          onSelect={setCategory}
          onToggle={toggleSidebar}
          folders={folders}
          folderCounts={folderCounts}
          folder={folder}
          onSelectFolder={selectFolder}
          onCreateFolder={createFolder}
          onRenameFolder={renameFolder}
          onDeleteFolder={deleteFolder}
          onDropItem={dropItem}
        />
        {items.length === 0 ? (
          <div className="flex flex-1 items-center justify-center text-[13px] text-muted">
            {query
              ? '見つかりませんでした'
              : tab === 'snippets' && folder !== null
                ? 'この区分にスニペットはありません'
                : category
                  ? 'この種別はありません'
                  : tab === 'snippets'
                    ? 'スニペットはまだありません'
                    : 'まだ何もコピーされていません'}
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
          folderLabel={previewItem.isSnippet ? folderLabel(previewItem.folderId) : undefined}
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
          onSnippet={() => openPicker(menuItem)}
          onUnsnippet={() => unsnippet(menuItem)}
          onDelete={() => deleteItem(menuItem)}
          onClose={closeMenu}
        />
      )}
      {dialog?.kind === 'name' && (
        <NameDialog title={dialog.title} initial={dialog.initial} onSubmit={folderSubmit(dialog.submit)} onClose={closeDialog} />
      )}
      {dialog?.kind === 'confirm' && (
        <ConfirmDialog message={dialog.message} confirmLabel={dialog.confirmLabel} onConfirm={dialog.onConfirm} onClose={closeDialog} />
      )}
      {dialog?.kind === 'picker' && (
        <FolderPicker
          title={dialog.mode === 'register' ? 'スニペットに登録' : '区分を変更'}
          folders={folders}
          initial={dialog.item.folderId}
          onPick={(folderId) => pickFolder(dialog.item, dialog.mode, folderId)}
          onCreate={createFolderInPicker}
          onClose={closeDialog}
        />
      )}
      {settingsOpen && <SettingsPanel onClose={closeSettings} onUndoable={showUndo} platform={platform} />}
      {notice !== null && (
        <Toast
          id={notice.id}
          message={notice.message}
          stacked
          onExpire={expireNotice}
          onUndo={notice.action && runNoticeAction}
          actionLabel={notice.action?.label}
          ms={notice.ms}
        />
      )}
      {undoToast !== null && <Toast id={undoToast.id} message={undoToast.message} onUndo={runUndo} onExpire={expireToast} />}
      <ResizeGrip />
    </div>
  )
}
