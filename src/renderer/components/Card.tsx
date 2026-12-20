import { useMemo } from 'react'
import type { Item } from '@shared/types'
import { highlighted } from '../lib/highlight'
import { CATEGORY_LABELS } from '@shared/category'
import { cardDetail } from '../lib/kind'
import { relativeTime } from '../lib/time'
import { tableOf } from '../lib/tableOf'

interface CardProps {
  item: Item
  selected: boolean
  onClick: () => void
  onDelete: () => void
  onContextMenu?: (e: React.MouseEvent) => void
}

function firstLines(text: string, n = 4): string {
  return text.split(/\r?\n/).slice(0, n).join('\n')
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

const preview = 'font-mono text-[11px] leading-[1.45] whitespace-pre overflow-hidden text-muted'

function Body({ item }: { item: Item }): React.JSX.Element {
  const thumb = item.thumbPath ?? (item.kind === 'image' ? item.imagePath : null)
  if (thumb && (item.kind === 'image' || item.kind === 'file')) {
    return (
      <div className="h-[110px] rounded-md bg-surface overflow-hidden flex items-center justify-center">
        <img src={window.clipper.fileUrl(thumb)} alt="" className="max-h-full max-w-full object-contain" />
      </div>
    )
  }
  const text = item.text ?? item.title
  if (item.category === 'cli' && item.kind === 'text') return <pre className={preview}>{firstLines(text)}</pre>
  switch (item.kind) {
    case 'code': {
      const html = highlighted(firstLines(text), item.lang)
      return html ? (
        <pre className={preview} dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre className={preview}>{firstLines(text)}</pre>
      )
    }
    case 'color':
      return (
        <div className="flex items-center gap-2.5">
          <div data-testid="swatch" className="h-9 w-14 rounded-md border border-border" style={{ backgroundColor: text }} />
          <span className="font-mono text-[12px] text-muted">{text}</span>
        </div>
      )
    case 'url':
      return (
        <div className="flex flex-col gap-0.5">
          <span className="text-[12px] font-medium text-accent truncate">{domainOf(text)}</span>
          <span className="text-[11px] text-muted truncate">{text}</span>
        </div>
      )
    case 'file':
      return (
        <div className="text-[12px] text-muted line-clamp-4 break-all">
          {(item.filePaths ?? []).map((p) => p.split(/[\\/]/).pop()).join('\n') || item.title}
        </div>
      )
    default:
      if (text.trim() === item.title.trim()) return <></>
      return <div className="text-[12px] leading-[1.5] text-muted whitespace-pre-wrap break-words line-clamp-4">{firstLines(text)}</div>
  }
}

export function Card({ item, selected, onClick, onDelete, onContextMenu }: CardProps): React.JSX.Element {
  const isTable = useMemo(() => tableOf(item, { forMark: true }) !== null, [item])
  const cat = item.category
  const detail = cardDetail(item)
  return (
    <div
      data-testid="card"
      onClick={onClick}
      onContextMenu={onContextMenu}
      className={[
        'relative flex flex-col gap-1.5 overflow-hidden rounded-lg border bg-card pb-2 cursor-default select-none min-w-0',
        selected ? 'border-accent ring-1 ring-accent' : 'border-border',
        item.filesMissing ? 'opacity-50' : ''
      ].join(' ')}
    >
      <div
        className="flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-semibold"
        style={{ color: `var(--cat-${cat})`, backgroundColor: `color-mix(in srgb, var(--cat-${cat}) 22%, var(--card))` }}
      >
        <span>{item.filesMissing ? '見つかりません' : CATEGORY_LABELS[cat]}</span>
        {detail && !item.filesMissing && <span className="font-normal">{detail}</span>}
        {isTable && <span className="ml-auto font-normal">表</span>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 px-2.5">
        {cat !== 'image' && <div className="truncate text-[12.5px] font-semibold text-text">{item.title}</div>}
        <Body item={item} />
      </div>
      <div className="flex items-center justify-between px-2.5 pt-0.5 text-[10.5px] text-muted">
        <button
          type="button"
          aria-label="削除"
          title="削除"
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation()
            onDelete()
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
          className="rounded p-0.5 text-muted hover:bg-surface hover:text-text"
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
            <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8h5.8l.6-8" />
          </svg>
        </button>
        <span>{relativeTime(item.lastUsedAt, Date.now())}</span>
      </div>
    </div>
  )
}
