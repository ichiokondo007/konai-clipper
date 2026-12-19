import { forwardRef, useEffect, useRef, useState } from 'react'
import type { Item } from '@shared/types'
import { Card } from './Card'

export function columnsFor(width: number): 3 | 4 {
  return width >= 1000 ? 4 : 3
}

interface CardGridProps {
  items: Item[]
  selectedIndex: number
  onSelect: (index: number) => void
  columns: 3 | 4
  onContextMenu: (index: number, e: React.MouseEvent) => void
}

export const CardGrid = forwardRef<HTMLDivElement, CardGridProps>(function CardGrid(
  { items, selectedIndex, onSelect, columns, onContextMenu },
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
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {items.map((item, i) => (
        <Card key={item.id} item={item} selected={i === selectedIndex} onClick={() => onSelect(i)} onContextMenu={(e) => onContextMenu(i, e)} />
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
