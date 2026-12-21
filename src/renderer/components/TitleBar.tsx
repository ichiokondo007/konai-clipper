import { useEffect, useState } from 'react'
import { useSettings } from '../hooks/useSettings'

const drag = { WebkitAppRegion: 'drag' } as React.CSSProperties
const noDrag = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

const iconButton = 'rounded px-1.5 py-0.5 text-[13px] outline-none focus-visible:ring-1 focus-visible:ring-accent'

interface TitleBarProps {
  onOpenSettings: () => void
}

/**
 * ドラッグで移動できる高さ 32px のバー。左端の ⚙ で設定を開き、右端の 📌 で固定表示を切り替える。
 * 記録の一時停止中はタイトルの横に「記録停止中」を出し、押すと再開する。
 * ボタンは Tab で回らない（Tab はタブの切り替え）。キーボードでは Ctrl+, と設定画面から同じことができる。
 */
export function TitleBar({ onOpenSettings }: TitleBarProps): React.JSX.Element {
  const { settings, update } = useSettings()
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
    <div style={drag} className="flex h-8 shrink-0 items-center justify-between border-b border-border bg-surface pl-1.5 pr-1.5 select-none">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-label="設定"
          title="設定（Ctrl+,）"
          tabIndex={-1}
          style={noDrag}
          onClick={onOpenSettings}
          className={`${iconButton} text-muted opacity-70 hover:opacity-100`}
        >
          {'\u2699\uFE0F'}
        </button>
        <span className="text-[11px] text-muted">konai-clipper</span>
        {settings?.paused && (
          <button
            type="button"
            title="押すと記録を再開します"
            tabIndex={-1}
            style={noDrag}
            onClick={() => void update({ paused: false })}
            className="rounded border border-danger/60 px-1.5 py-px text-[11px] text-danger outline-none hover:bg-card focus-visible:ring-1 focus-visible:ring-accent"
          >
            ⏸ 記録停止中
          </button>
        )}
      </div>
      <button
        type="button"
        aria-label="固定表示"
        title="固定表示"
        aria-pressed={pinned}
        tabIndex={-1}
        style={noDrag}
        onClick={toggle}
        className={`${iconButton} ${pinned ? 'bg-tab-on text-text' : 'text-muted opacity-70 hover:opacity-100'}`}
      >
        {'\u{1F4CC}'}
      </button>
    </div>
  )
}
