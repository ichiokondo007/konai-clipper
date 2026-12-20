import { CATEGORIES, type Category, type CategoryCounts, type Folder, type FolderCounts, type FolderFilter } from '@shared/types'
import { CATEGORY_LABELS } from '@shared/category'
import { FolderSection } from './FolderSection'

interface Props {
  open: boolean
  counts: CategoryCounts | null
  selected: Category | null // null = すべて
  onSelect: (category: Category | null) => void
  onToggle: () => void
  folders: Folder[]
  folderCounts: FolderCounts | null
  folder: FolderFilter | null
  onSelectFolder: (folder: FolderFilter) => void
  onCreateFolder: (parentId: number | null) => void
  onRenameFolder: (folder: Folder) => void
  onDeleteFolder: (folder: Folder) => void
  onDropItem: (itemId: number, folderId: number | null) => void
}

const SVG = { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const ICONS: Record<Category | 'all', React.JSX.Element> = {
  all: (
    <>
      <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
    </>
  ),
  text: <path d="M3 4h10M3 8h10M3 12h6" />,
  cli: <path d="M3 4l4 4-4 4M8.5 12H13" />,
  url: <path d="M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 013.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 014.5 9l1-1" />,
  notion: <path d="M4 2.5h6l2.5 2.5v8.5H4zM6 7h4M6 10h4" />,
  file: <path d="M4 2.5h5l3 3v8H4zM9 2.5v3h3" />,
  folder: <path d="M2.5 4.5h4l1.5 1.5h5.5v6.5h-11z" />,
  image: (
    <>
      <rect x="2.5" y="3" width="11" height="10" rx="1.5" />
      <path d="M3 11.5l3-3 2.5 2.5 2-2 2.5 2.5" />
    </>
  ),
  other: <path d="M4 8h.01M8 8h.01M12 8h.01" strokeWidth={2.4} />
}

function Icon({ name }: { name: Category | 'all' }): React.JSX.Element {
  return (
    <svg {...SVG} aria-hidden="true" style={name === 'all' ? undefined : { color: `var(--cat-${name})` }}>
      {ICONS[name]}
    </svg>
  )
}

export function Sidebar({ open, counts, selected, onSelect, onToggle, ...folderProps }: Props): React.JSX.Element {
  const rows: { key: Category | 'all'; label: string; value: Category | null }[] = [
    { key: 'all', label: 'すべて', value: null },
    ...CATEGORIES.map((c) => ({ key: c, label: CATEGORY_LABELS[c], value: c }))
  ]
  return (
    <nav className={`flex shrink-0 flex-col overflow-y-auto border-r border-border py-2 ${open ? 'w-[150px] px-2' : 'w-10 items-center px-1'}`}>
      <div className={`mb-1 flex items-center ${open ? 'justify-between px-1' : 'justify-center'}`}>
        {open && <span className="text-[11px] text-muted">種別</span>}
        <button
          tabIndex={-1}
          onClick={onToggle}
          aria-label={open ? 'サイドバーを閉じる' : 'サイドバーを開く'}
          title={`${open ? 'サイドバーを閉じる' : 'サイドバーを開く'} (Ctrl+B)`}
          className="rounded-md p-1 text-muted hover:bg-surface hover:text-text"
        >
          <svg {...SVG} aria-hidden="true">
            <rect x="2.5" y="3" width="11" height="10" rx="1.5" />
            <path d="M6.5 3v10" />
          </svg>
        </button>
      </div>
      {rows.map(({ key, label, value }) => {
        const count = counts?.[key]
        const isSelected = selected === value
        const hint = count === undefined ? label : `${label} ${count}`
        return (
          <button
            key={key}
            tabIndex={-1}
            onClick={() => onSelect(value)}
            aria-current={isSelected ? 'true' : undefined}
            aria-label={open ? undefined : hint}
            title={open ? undefined : hint}
            className={`flex items-center rounded-md text-[12px] hover:bg-surface ${
              open ? 'gap-2 px-2 py-1.5' : 'p-1.5'
            } ${isSelected ? 'bg-surface' : ''} ${count === 0 ? 'text-muted' : 'text-text'}`}
          >
            <Icon name={key} />
            {open && (
              <>
                <span className="flex-1 truncate text-left">{label}</span>
                <span className="text-[11px] tabular-nums text-muted">{count ?? ''}</span>
              </>
            )}
          </button>
        )
      })}
      {open && (
        <FolderSection
          folders={folderProps.folders}
          counts={folderProps.folderCounts}
          selected={folderProps.folder}
          onSelect={folderProps.onSelectFolder}
          onCreate={folderProps.onCreateFolder}
          onRename={folderProps.onRenameFolder}
          onDelete={folderProps.onDeleteFolder}
          onDropItem={folderProps.onDropItem}
        />
      )}
    </nav>
  )
}
