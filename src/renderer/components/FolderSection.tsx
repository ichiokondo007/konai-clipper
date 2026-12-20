import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Folder, FolderCounts, FolderFilter } from '@shared/types'
import { folderTree, MAX_FOLDER_DEPTH, subtreeCount, type FolderNode } from '@shared/folder'

interface Props {
  folders: Folder[]
  counts: FolderCounts | null
  selected: FolderFilter | null
  onSelect: (folder: FolderFilter) => void
  onCreate: (parentId: number | null) => void
  onRename: (folder: Folder) => void
  onDelete: (folder: Folder) => void
  /** 区分へのドロップ（Task 7 で配線する） */
  onDropItem: (itemId: number, folderId: number | null) => void
}

const INDENT = 12

const rowClass = (isSelected: boolean, count: number | undefined): string =>
  `flex min-w-0 flex-1 items-center gap-1 rounded-md py-1.5 pr-2 text-[12px] hover:bg-surface ${isSelected ? 'bg-surface' : ''} ${
    count === 0 ? 'text-muted' : 'text-text'
  }`

/** サイドバーの「区分」欄。ツリー・件数・＋・右クリックメニュー */
export function FolderSection({ folders, counts, selected, onSelect, onCreate, onRename, onDelete }: Props): React.JSX.Element {
  const tree = useMemo(() => folderTree(folders), [folders])
  const [closed, setClosed] = useState<ReadonlySet<number>>(new Set())
  const [menu, setMenu] = useState<{ x: number; y: number; node: FolderNode } | null>(null)

  const toggle = (id: number): void =>
    setClosed((s) => {
      const next = new Set(s)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const rows: React.JSX.Element[] = []
  const walk = (nodes: FolderNode[]): void => {
    for (const node of nodes) {
      const { folder, depth, children } = node
      const count = counts ? subtreeCount(folders, counts, folder.id) : undefined
      const isOpen = !closed.has(folder.id)
      rows.push(
        <div key={folder.id} className="relative flex items-center">
          {children.length > 0 && (
            <button
              tabIndex={-1}
              onClick={() => toggle(folder.id)}
              aria-label={`「${folder.name}」を${isOpen ? '閉じる' : '開く'}`}
              aria-expanded={isOpen}
              className="absolute top-1/2 z-10 w-4 -translate-y-1/2 text-center text-[10px] text-muted hover:text-text"
              style={{ left: (depth - 1) * INDENT }}
            >
              {isOpen ? '▾' : '▸'}
            </button>
          )}
          <button
            tabIndex={-1}
            onClick={() => onSelect(folder.id)}
            onContextMenu={(e) => {
              e.preventDefault()
              setMenu({ x: e.clientX, y: e.clientY, node })
            }}
            aria-current={selected === folder.id ? 'true' : undefined}
            title={folder.name}
            className={rowClass(selected === folder.id, count)}
            style={{ paddingLeft: (depth - 1) * INDENT + 18 }}
          >
            <span className="flex-1 truncate text-left">{folder.name}</span>
            <span className="text-[11px] tabular-nums text-muted">{count ?? ''}</span>
          </button>
        </div>
      )
      if (isOpen) walk(children)
    }
  }
  walk(tree)

  return (
    <div className="mt-3 flex flex-col">
      <div className="mb-1 flex items-center justify-between px-1">
        <span className="text-[11px] text-muted">区分</span>
        <button
          tabIndex={-1}
          onClick={() => onCreate(null)}
          aria-label="区分を作成"
          title="区分を作成"
          className="rounded-md px-1 text-[13px] leading-none text-muted hover:bg-surface hover:text-text"
        >
          ＋
        </button>
      </div>
      <button
        tabIndex={-1}
        onClick={() => onSelect('none')}
        aria-current={selected === 'none' ? 'true' : undefined}
        className={rowClass(selected === 'none', counts?.none)}
        style={{ paddingLeft: 18 }}
      >
        <span className="flex-1 truncate text-left">区分なし</span>
        <span className="text-[11px] tabular-nums text-muted">{counts?.none ?? ''}</span>
      </button>
      {rows}
      {menu && (
        <FolderMenu
          key={`${menu.node.folder.id}:${menu.x}:${menu.y}`}
          x={menu.x}
          y={menu.y}
          canCreateInside={menu.node.depth < MAX_FOLDER_DEPTH}
          onCreateInside={() => onCreate(menu.node.folder.id)}
          onRename={() => onRename(menu.node.folder)}
          onDelete={() => onDelete(menu.node.folder)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  )
}

interface MenuProps {
  x: number
  y: number
  canCreateInside: boolean
  onCreateInside: () => void
  onRename: () => void
  onDelete: () => void
  onClose: () => void
}

/** 区分の行の右クリックメニュー。表示中のキーはグリッドへ渡さない */
function FolderMenu({ x, y, canCreateInside, onCreateInside, onRename, onDelete, onClose }: MenuProps): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  const entries = useMemo(
    () =>
      [
        canCreateInside ? { label: '中に区分を作成', run: onCreateInside } : null,
        { label: '名前を変更', run: onRename },
        { label: '削除', run: onDelete }
      ].filter((e) => e !== null),
    [canCreateInside, onCreateInside, onRename, onDelete]
  )
  const [active, setActive] = useState(0)
  const stateRef = useRef({ active, entries, onClose })
  stateRef.current = { active, entries, onClose }

  useLayoutEffect(() => {
    const r = rootRef.current?.getBoundingClientRect()
    if (!r) return
    setPos({
      x: Math.max(4, Math.min(x, window.innerWidth - (r.width || 150) - 4)),
      y: Math.max(4, Math.min(y, window.innerHeight - (r.height || 90) - 4))
    })
  }, [x, y])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing || e.keyCode === 229) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const s = stateRef.current
      if (e.key === 'Escape') return s.onClose()
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const d = e.key === 'ArrowDown' ? 1 : -1
        return setActive((s.active + d + s.entries.length) % s.entries.length)
      }
      if (e.key === 'Enter' && !e.repeat) {
        s.onClose()
        s.entries[s.active]?.run()
      }
    }
    const onDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) stateRef.current.onClose()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', onDown, true)
    }
  }, [])

  return (
    <div
      ref={rootRef}
      role="menu"
      aria-label="区分のメニュー"
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 min-w-[140px] rounded-lg border border-border bg-surface py-1 text-[12.5px] text-text shadow-lg"
      style={{ left: pos.x, top: pos.y }}
    >
      {entries.map((entry, i) => (
        <div
          key={entry.label}
          role="menuitem"
          data-active={i === active ? 'true' : undefined}
          onMouseEnter={() => setActive(i)}
          onClick={() => {
            onClose()
            entry.run()
          }}
          className={`cursor-default select-none px-3 py-1 ${i === active ? 'bg-card ring-1 ring-inset ring-accent' : 'hover:bg-card'}`}
        >
          {entry.label}
        </div>
      ))}
    </div>
  )
}
