import { useEffect, useState } from 'react'

const drag = { WebkitAppRegion: 'drag' } as React.CSSProperties
const noDrag = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

/** ドラッグで移動できる高さ 32px のバー。右端の 📌 で固定表示を切り替える。 */
export function TitleBar(): React.JSX.Element {
  const [pinned, setPinned] = useState(false)
  useEffect(() => {
    let alive = true
    window.clipper
      .isPinned()
      .then((on) => alive && setPinned(on))
      .catch((err) => console.error('isPinned failed', err))
    return () => {
      alive = false
    }
  }, [])
  const toggle = (): void => {
    window.clipper
      .setPinned(!pinned)
      .then(setPinned)
      .catch((err) => console.error('setPinned failed', err))
  }
  return (
    <div style={drag} className="flex h-8 shrink-0 items-center justify-between border-b border-border bg-surface pl-3 pr-1.5 select-none">
      <span className="text-[11px] text-muted">konai-clipper</span>
      <button
        type="button"
        aria-label="固定表示"
        title="固定表示"
        aria-pressed={pinned}
        tabIndex={-1}
        style={noDrag}
        onClick={toggle}
        className={`rounded px-1.5 py-0.5 text-[13px] ${pinned ? 'bg-tab-on text-text' : 'text-muted opacity-70 hover:opacity-100'}`}
      >
        {'\u{1F4CC}'}
      </button>
    </div>
  )
}
