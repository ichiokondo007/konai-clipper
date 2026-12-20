import { forwardRef, useEffect, useRef, useState } from 'react'
import type { Item } from '@shared/types'
import { Card } from './Card'
import { ErrorBoundary } from './ErrorBoundary'

export function columnsFor(width: number): 3 | 4 {
  return width >= 1000 ? 4 : 3
}

interface CardGridProps {
  items: Item[]
  selectedIndex: number
  onSelect: (index: number) => void
  onDelete: (item: Item) => void
  onCopy: (index: number) => void
  showPin: boolean
  onTogglePin: (index: number) => void
  columns: 3 | 4
  onContextMenu: (index: number, e: React.MouseEvent) => void
}

export const CardGrid = forwardRef<HTMLDivElement, CardGridProps>(function CardGrid(
  { items, selectedIndex, onSelect, onDelete, onCopy, showPin, onTogglePin, columns, onContextMenu },
  outerRef
) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current?.children[selectedIndex] as HTMLElement | undefined
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedIndex])
  return (
    <div
      ref={(el) => {
        ref.current = el
        if (typeof outerRef === 'function') outerRef(el)
        else if (outerRef) outerRef.current = el
      }}
      tabIndex={-1}
      className="grid flex-1 content-start gap-2 overflow-y-auto p-3 outline-none"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridAutoRows: 'max-content' }}
    >
      {items.map((item, i) => (
        <ErrorBoundary
          key={item.id}
          fallback={
            <div data-testid="card" onClick={() => onSelect(i)} onContextMenu={(e) => onContextMenu(i, e)} className="truncate rounded-lg border border-border bg-card p-2.5 text-[12.5px] text-muted">
              {item.title}
            </div>
          }
        >
          <Card
            item={item}
            selected={i === selectedIndex}
            onClick={() => onSelect(i)}
            onDelete={() => onDelete(item)}
            onCopy={() => onCopy(i)}
            showPin={showPin}
            onTogglePin={() => onTogglePin(i)}
            onContextMenu={(e) => onContextMenu(i, e)}
          />
        </ErrorBoundary>
      ))}
    </div>
  )
})

export function useColumns(): 3 | 4 {
  const [cols, setCols] = useState<3 | 4>(() => columnsFor(window.innerWidth))
  useEffect(() => {
    const on = (): void => setCols(columnsFor(window.innerWidth))
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return cols
}
