import { useRef } from 'react'

/** 右下のサイズ変更グリップ。ポインタの移動量を 1 フレームにまとめてメインへ送る。 */
export function ResizeGrip(): React.JSX.Element {
  const pending = useRef({ dx: 0, dy: 0, raf: 0 })
  const flush = (): void => {
    const p = pending.current
    p.raf = 0
    const { dx, dy } = p
    p.dx = 0
    p.dy = 0
    if (dx || dy) window.clipper.resizeBy(dx, dy).catch((err) => console.error('resizeBy failed', err))
  }
  return (
    <div
      aria-hidden="true"
      style={{ WebkitAppRegion: 'no-drag', cursor: 'nwse-resize' } as React.CSSProperties}
      className="fixed bottom-0 right-0 z-40 h-[14px] w-[14px] touch-none"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        e.preventDefault()
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const p = pending.current
        p.dx += e.movementX
        p.dy += e.movementY
        if (!p.raf) p.raf = requestAnimationFrame(flush)
      }}
      onPointerUp={(e) => {
        e.currentTarget.releasePointerCapture(e.pointerId)
        if (pending.current.raf) cancelAnimationFrame(pending.current.raf)
        flush()
      }}
    >
      <svg width="14" height="14" viewBox="0 0 14 14" className="text-muted" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
        <path d="M12 5L5 12M12 9L9 12" />
      </svg>
    </div>
  )
}
