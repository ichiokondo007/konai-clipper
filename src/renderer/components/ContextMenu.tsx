import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Item } from '@shared/types'
import type { OutputFormat } from '@shared/table'
import { tableOf } from '../lib/tableOf'
import type { Tab } from './TabBar'

interface ContextMenuProps {
  x: number
  y: number
  item: Item
  tab: Tab
  onPreview: () => void
  onCopy: () => void
  onTogglePin: () => void
  onConvert: (to: OutputFormat) => void
  /** 履歴タブ: スニペットに登録…、スニペットタブ: 区分を変更… */
  onSnippet: () => void
  onUnsnippet: () => void
  onDelete: () => void
  onClose: () => void
}

type TopId = 'preview' | 'copy' | 'pin' | 'convert' | 'snippet' | 'unsnippet' | 'delete'

const FORMATS: { to: OutputFormat; label: string }[] = [
  { to: 'markdown', label: 'Markdown 表' },
  { to: 'csv', label: 'CSV' },
  { to: 'tsv', label: 'TSV' }
]

const panel = 'min-w-[150px] rounded-lg border border-border bg-surface py-1 text-[12.5px] text-text shadow-lg'

interface RowProps {
  label: string
  hint?: string
  arrow?: boolean
  disabled?: boolean
  active: boolean
  expanded?: boolean
  onHover: () => void
  onClick: () => void
}

function Row({ label, hint, arrow, disabled, active, expanded, onHover, onClick }: RowProps): React.JSX.Element {
  return (
    <div
      role="menuitem"
      aria-disabled={disabled ? true : undefined}
      aria-haspopup={arrow ? 'menu' : undefined}
      aria-expanded={arrow ? expanded : undefined}
      data-active={active && !disabled ? 'true' : undefined}
      onMouseEnter={onHover}
      onClick={(e) => {
        e.stopPropagation()
        if (!disabled) onClick()
      }}
      className={[
        'flex items-center justify-between gap-6 px-3 py-1 cursor-default select-none',
        disabled ? 'text-muted opacity-50' : active ? 'bg-card ring-1 ring-inset ring-accent' : 'hover:bg-card'
      ].join(' ')}
    >
      <span>{label}</span>
      {hint && <span className="text-[11px] text-muted">{hint}</span>}
      {arrow && <span className="text-[11px] text-muted">▸</span>}
    </div>
  )
}

export function ContextMenu({ x, y, item, tab, onPreview, onCopy, onTogglePin, onConvert, onSnippet, onUnsnippet, onDelete, onClose }: ContextMenuProps): React.JSX.Element {
  const table = useMemo(() => tableOf(item), [item])
  const rootRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  const [flip, setFlip] = useState(false)
  const topEnabled: TopId[] = useMemo(
    () =>
      (['preview', 'copy', 'pin', 'convert', 'snippet', 'unsnippet', 'delete'] as TopId[]).filter(
        (id) => (id !== 'convert' || table !== null) && (id !== 'pin' || tab === 'history') && (id !== 'unsnippet' || tab === 'snippets')
      ),
    [table, tab]
  )
  const subEnabled = useMemo(() => FORMATS.filter((f) => table !== null && f.to !== table.format).map((f) => f.to), [table])
  const [top, setTop] = useState<TopId>('preview')
  const [sub, setSub] = useState<OutputFormat | null>(null) // サブメニューが開いていれば、その中の選択位置
  const [subOpen, setSubOpen] = useState(false)
  const subRef = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancelClose = (): void => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = null
  }
  useEffect(() => cancelClose, [])

  // サブメニューの実測の幅で、右にはみ出すなら左側へ出す
  useLayoutEffect(() => {
    const root = rootRef.current?.getBoundingClientRect()
    const s = subRef.current?.getBoundingClientRect()
    if (subOpen && root && s) setFlip(root.right + s.width + 2 > window.innerWidth)
  }, [subOpen, pos])

  // 画面外にはみ出さないよう内側へずらす
  useLayoutEffect(() => {
    const r = rootRef.current?.getBoundingClientRect()
    if (!r) return
    const w = r.width || 170
    const h = r.height || 130
    setPos({
      x: Math.max(4, Math.min(x, window.innerWidth - w - 4)),
      y: Math.max(4, Math.min(y, window.innerHeight - h - 4))
    })
  }, [x, y])

  const openSub = (): void => {
    if (subEnabled.length === 0) return
    setSubOpen(true)
    setSub(subEnabled[0])
  }
  const run = (fn: () => void): void => {
    onClose()
    fn()
  }

  const stateRef = useRef({ top, sub, subOpen })
  stateRef.current = { top, sub, subOpen }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing || e.keyCode === 229) return
      // メニュー表示中のキーはグリッドへ渡さない（後続のリスナーが再描画後の状態で受け取らないよう止める）
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.ctrlKey || e.metaKey) return
      const s = stateRef.current
      const move = (list: string[], cur: string | null, d: 1 | -1): string => {
        const i = cur === null ? -1 : list.indexOf(cur)
        return list[(i + d + list.length) % list.length]
      }
      if (e.key === 'Escape') return onClose()
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const d = e.key === 'ArrowDown' ? 1 : -1
        if (s.subOpen) setSub(move(subEnabled, s.sub, d) as OutputFormat)
        else setTop(move(topEnabled, s.top, d) as TopId)
        return
      }
      if (e.key === 'ArrowLeft') return s.subOpen ? (setSubOpen(false), setSub(null)) : undefined
      if (e.key === 'ArrowRight') return s.top === 'convert' && !s.subOpen ? openSub() : undefined
      if (e.key === 'Enter') {
        if (e.repeat) return
        if (s.subOpen) return s.sub ? run(() => onConvert(s.sub as OutputFormat)) : undefined
        if (s.top === 'preview') return run(onPreview)
        if (s.top === 'copy') return run(onCopy)
        if (s.top === 'pin') return run(onTogglePin)
        if (s.top === 'snippet') return run(onSnippet)
        if (s.top === 'unsnippet') return run(onUnsnippet)
        if (s.top === 'delete') return run(onDelete)
        return openSub()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subEnabled, topEnabled, onPreview, onCopy, onTogglePin, onConvert, onSnippet, onUnsnippet, onDelete, onClose])

  // メニュー外のクリックで閉じる
  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) onClose()
    }
    window.addEventListener('mousedown', onDown, true)
    return () => window.removeEventListener('mousedown', onDown, true)
  }, [onClose])

  const hoverTop = (id: TopId): void => {
    setTop(id)
    cancelClose()
    if (id === 'convert') {
      setSubOpen(true)
      setSub(null)
    } else if (subOpen) {
      // 斜めに動かしてサブメニューへ向かう間にちらつかないよう、少し待ってから閉じる
      closeTimer.current = setTimeout(() => {
        setSubOpen(false)
        setSub(null)
      }, 150)
    }
  }

  return (
    <div
      ref={rootRef}
      role="menu"
      aria-label="項目のメニュー"
      onContextMenu={(e) => e.preventDefault()}
      className={`fixed z-50 ${panel}`}
      style={{ left: pos.x, top: pos.y }}
    >
      <Row label="プレビュー" hint="Space" active={top === 'preview'} onHover={() => hoverTop('preview')} onClick={() => run(onPreview)} />
      <Row label="コピー" hint="Enter" active={top === 'copy'} onHover={() => hoverTop('copy')} onClick={() => run(onCopy)} />
      {tab === 'history' && (
        <Row
          label={item.isPinned ? 'ピンを外す' : 'ピン止め'}
          hint="Ctrl+P"
          active={top === 'pin'}
          onHover={() => hoverTop('pin')}
          onClick={() => run(onTogglePin)}
        />
      )}
      <div className="relative">
        <Row
          label="表に変換"
          arrow
          disabled={table === null}
          active={top === 'convert'}
          expanded={subOpen}
          onHover={() => (table ? hoverTop('convert') : undefined)}
          onClick={openSub}
        />
        {subOpen && table && (
          <div
            ref={subRef}
            role="menu"
            aria-label="変換先"
            onMouseEnter={cancelClose}
            className={`absolute top-0 ${flip ? 'right-full mr-0.5' : 'left-full ml-0.5'} ${panel}`}
          >
            {FORMATS.map((f) => (
              <Row
                key={f.to}
                label={f.label}
                disabled={f.to === table.format}
                active={sub === f.to}
                onHover={() => setSub(f.to)}
                onClick={() => run(() => onConvert(f.to))}
              />
            ))}
          </div>
        )}
      </div>
      <Row
        label={tab === 'history' ? 'スニペットに登録…' : '区分を変更…'}
        hint="Ctrl+S"
        active={top === 'snippet'}
        onHover={() => hoverTop('snippet')}
        onClick={() => run(onSnippet)}
      />
      {tab === 'snippets' && (
        <Row label="スニペットから外す" active={top === 'unsnippet'} onHover={() => hoverTop('unsnippet')} onClick={() => run(onUnsnippet)} />
      )}
      <div className="my-1 border-t border-border" />
      <Row label="削除" hint="Delete" active={top === 'delete'} onHover={() => hoverTop('delete')} onClick={() => run(onDelete)} />
    </div>
  )
}
