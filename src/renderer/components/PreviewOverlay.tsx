import { useEffect, useRef, useState } from 'react'
import type { Item } from '@shared/types'
import { CATEGORY_LABELS } from '@shared/category'
import { highlighted } from '../lib/highlight'
import { cardDetail, isCommandText, kindLabel } from '../lib/kind'
import { dateTime, relativeTime } from '../lib/time'
import { rotate, zoomIn, zoomOut, type View } from '../lib/zoom'

interface PreviewOverlayProps {
  item: Item
  hasPrev: boolean
  hasNext: boolean
  infoOpen: boolean
  onToggleInfo: () => void
  onClose: () => void
  onCopy: () => void
  onSave: () => void
  onPrev: () => void
  onNext: () => void
  /** スニペットのときだけ渡す。INFO 欄に「区分」行を出す */
  folderLabel?: string
}

const FIT_VIEW: View = { scale: 'fit', rotation: 0 }
const NO_OFFSET = { x: 0, y: 0 }
const WHEEL_STEP = 40 // これだけ deltaY がたまったら 1 段（トラックパッドで飛びすぎない）

/** 画像として表示するファイル。画像は原寸、画像ファイルはサムネイル（clip-file:// は画像とサムネイルの置き場しか出さない） */
function imageSource(item: Item): string | null {
  if (item.kind === 'image') return item.imagePath
  if (item.kind === 'file') return item.thumbPath
  return null
}

function extension(path: string | null | undefined): string | null {
  const m = path?.match(/\.([A-Za-z0-9]+)$/)
  return m ? m[1].toUpperCase() : null
}

function lineCount(text: string): number {
  return text.replace(/\r?\n$/, '').split(/\r?\n/).length
}

function metaLine(item: Item): string {
  const when = relativeTime(item.lastUsedAt, Date.now())
  const text = item.text ?? item.title
  switch (item.kind) {
    case 'image': {
      const size = item.width && item.height ? `${item.width}×${item.height}` : null
      return [size, extension(item.imagePath), when].filter(Boolean).join(' · ')
    }
    case 'file':
      return `${item.filePaths?.length ?? 0} 件 · ${when}`
    case 'text':
    case 'code':
      return `${lineCount(text)} 行 · ${[...text].length} 文字 · ${when}`
    default:
      return `${kindLabel(item)} · ${when}`
  }
}

const mono = 'font-mono text-[13px] leading-[1.55] whitespace-pre-wrap break-all'

function Content({ item }: { item: Item }): React.JSX.Element {
  const text = item.text ?? item.title
  if (isCommandText(item)) return <pre className={`${mono} w-full`}>{text}</pre>
  switch (item.kind) {
    case 'image':
      return <div className="text-muted">画像が見つかりません</div>
    case 'code': {
      const html = highlighted(text, item.lang)
      return html ? (
        <pre className={`${mono} w-full`} dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre className={`${mono} w-full`}>{text}</pre>
      )
    }
    case 'color':
      return (
        <div className="flex flex-col items-center gap-4">
          <div data-testid="preview-swatch" className="h-48 w-72 rounded-xl border border-border" style={{ backgroundColor: text }} />
          <span className="font-mono text-[18px]">{text}</span>
        </div>
      )
    case 'file':
      return (
        <div className="w-full">
          {item.filesMissing && <div className="mb-2 text-[12px] text-muted">見つからないファイルがあります</div>}
          <ul className="flex flex-col gap-1 font-mono text-[13px] break-all">
            {(item.filePaths ?? []).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )
    case 'url':
      return <div className="w-full break-all text-[16px] text-accent">{text}</div>
    default:
      return <div className="w-full whitespace-pre-wrap break-words text-[14px] leading-[1.6]">{text}</div>
  }
}

interface StageProps {
  src: string
  alt: string
  initialSize: { w: number; h: number } | null
  view: View
  offset: { x: number; y: number }
  onFitChange: (fit: number) => void
  onWheelStep: (dir: 1 | -1) => void
  onPan: (offset: { x: number; y: number }) => void
  onPanEnd: () => void
}

/** 拡大縮小・回転・ドラッグ移動できる画像。倍率は枠の中央を基準にする */
function ImageStage({ src, alt, initialSize, view, offset, onFitChange, onWheelStep, onPan, onPanEnd }: StageProps): React.JSX.Element {
  const boxRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [natural, setNatural] = useState(initialSize)
  const wheel = useRef(0)

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const measure = (): void => setBox({ w: el.clientWidth, h: el.clientHeight })
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // 枠に収まる倍率（原寸より大きくはしない）。寸法が分からない間は 1
  const turned = view.rotation % 180 !== 0
  const w = natural ? (turned ? natural.h : natural.w) : 0
  const h = natural ? (turned ? natural.w : natural.h) : 0
  const fit = box.w > 0 && box.h > 0 && w > 0 && h > 0 ? Math.min(1, box.w / w, box.h / h) : 1
  useEffect(() => onFitChange(fit), [fit, onFitChange])
  const scale = view.scale === 'fit' ? fit : view.scale
  const canPan = scale > 1

  const onMouseDown = (e: React.MouseEvent): void => {
    e.preventDefault() // 画像のネイティブなドラッグとフォーカス移動を止める
    if (!canPan || e.button !== 0) return
    const start = { x: e.clientX, y: e.clientY }
    const from = offset
    const move = (ev: MouseEvent): void => onPan({ x: from.x + ev.clientX - start.x, y: from.y + ev.clientY - start.y })
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      onPanEnd()
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  return (
    <div
      ref={boxRef}
      data-testid="preview-stage"
      className="relative h-full w-full overflow-hidden"
      onWheel={(e) => {
        wheel.current += e.deltaY
        if (Math.abs(wheel.current) < WHEEL_STEP) return
        onWheelStep(wheel.current < 0 ? 1 : -1)
        wheel.current = 0
      }}
    >
      <img
        src={window.clipper.fileUrl(src)}
        alt={alt}
        draggable={false}
        onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        onMouseDown={onMouseDown}
        className={`absolute left-1/2 top-1/2 max-w-none select-none ${canPan ? 'cursor-grab active:cursor-grabbing' : ''}`}
        style={{
          visibility: natural ? 'visible' : 'hidden',
          transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${view.rotation}deg) scale(${scale})`
        }}
      />
    </div>
  )
}

function InfoPane({ item, folderLabel }: { item: Item; folderLabel?: string }): React.JSX.Element {
  const rows: [string, React.ReactNode][] = [['種別', CATEGORY_LABELS[item.category]]]
  if (folderLabel !== undefined) rows.push(['区分', folderLabel])
  const text = item.text ?? item.title
  const chars = `${[...text].length} 文字`
  const detail = cardDetail(item)
  if (detail && detail !== chars) rows.push(['補足', detail])
  if (item.kind === 'text' || item.kind === 'code') {
    rows.push(['行数', `${lineCount(text)} 行`])
    rows.push(['文字数', chars])
  }
  if (item.category === 'image') {
    const format = extension(item.kind === 'image' ? item.imagePath : item.filePaths?.[0])
    if (format) rows.push(['形式', format])
  }
  rows.push(['作成日時', dateTime(item.createdAt)])
  rows.push(['最後に使った日時', dateTime(item.lastUsedAt)])
  if (item.kind === 'file' && item.filePaths?.length) {
    rows.push([
      'パス',
      <ul className="flex flex-col gap-1 font-mono text-[11.5px] break-all">
        {item.filePaths.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    ])
  }
  return (
    <aside data-testid="preview-info" className="w-[220px] shrink-0 overflow-auto border-l border-border px-3 py-3 text-[12px]">
      <dl className="flex flex-col gap-2.5">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[11px] text-muted">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  )
}

interface ToolButtonProps {
  label: string
  onClick: () => void
  children: React.ReactNode
  disabled?: boolean
  pressed?: boolean
  className?: string
}

/** プレビューのボタン。Tab で辿れず、押してもフォーカスを奪わない（Space・矢印を効かせ続けるため） */
function ToolButton({ label, onClick, children, disabled = false, pressed, className = '' }: ToolButtonProps): React.JSX.Element {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      title={label}
      aria-disabled={disabled || undefined}
      aria-pressed={pressed}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation()
        if (!disabled) onClick()
      }}
      className={`rounded px-2 py-0.5 ${disabled ? 'cursor-default opacity-30' : 'hover:bg-surface hover:text-text'} ${pressed ? 'bg-surface text-text' : ''} ${className}`}
    >
      {children}
    </button>
  )
}

/** Quick Look 風のプレビュー。移動・閉じる・コピーは useKeyboard、拡大縮小・回転・INFO のキーはここで受ける。 */
export function PreviewOverlay(props: PreviewOverlayProps): React.JSX.Element {
  const { item, hasPrev, hasNext, infoOpen, onToggleInfo, onClose, onCopy, onSave, onPrev, onNext, folderLabel } = props
  const src = imageSource(item)
  const [view, setView] = useState<View>(FIT_VIEW)
  const [offset, setOffset] = useState(NO_OFFSET)
  const [fitScale, setFitScale] = useState(1)
  const justPanned = useRef(false)

  // カードを切り替えたら表示を初期状態に戻す
  const [shownId, setShownId] = useState(item.id)
  if (shownId !== item.id) {
    setShownId(item.id)
    setView(FIT_VIEW)
    setOffset(NO_OFFSET)
    setFitScale(1)
  }

  const setScale = (scale: View['scale']): void => {
    setView((v) => ({ ...v, scale }))
    if (scale === 'fit' || scale <= 1) setOffset(NO_OFFSET)
  }
  const zoom = (dir: 1 | -1): void => {
    const current = view.scale === 'fit' ? fitScale : view.scale
    setScale(dir > 0 ? zoomIn(current) : zoomOut(current))
  }
  const turn = (): void => setView((v) => ({ ...v, rotation: rotate(v.rotation) }))

  const keys = useRef({ zoom, setScale, turn, onToggleInfo, hasImage: src !== null })
  keys.current = { zoom, setScale, turn, onToggleInfo, hasImage: src !== null }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing || e.keyCode === 229) return // IME 変換中はキーを奪わない
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const k = keys.current
      if (e.key === 'i') {
        e.preventDefault()
        if (!e.repeat) k.onToggleInfo()
        return
      }
      if (!k.hasImage) return
      if (e.key === '+' || e.key === '=') return e.preventDefault(), k.zoom(1)
      if (e.key === '-') return e.preventDefault(), k.zoom(-1)
      if (e.key === '0') return e.preventDefault(), k.setScale('fit')
      if (e.key === 'r') return e.preventDefault(), e.repeat ? undefined : k.turn()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const shownScale = view.scale === 'fit' ? fitScale : view.scale
  const sideButton = 'absolute top-1/2 -translate-y-1/2 rounded-full bg-black/40 px-3 py-2 text-[18px] text-white'

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="プレビュー"
      data-testid="preview-backdrop"
      onClick={() => {
        if (justPanned.current) return // ドラッグを背景の上で離したときの click では閉じない
        onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-14 py-6"
    >
      <ToolButton label="前へ" onClick={onPrev} disabled={!hasPrev} className={`${sideButton} left-3`}>
        ‹
      </ToolButton>
      <ToolButton label="次へ" onClick={onNext} disabled={!hasNext} className={`${sideButton} right-3`}>
        ›
      </ToolButton>
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-full w-full max-w-[1100px] flex-col overflow-hidden rounded-xl border border-border bg-bg text-text shadow-2xl ${src ? 'h-full' : ''}`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border py-1.5 pl-4 pr-2 text-[12.5px]">
          <span className="truncate font-semibold">{item.title}</span>
          <span className="flex shrink-0 items-center gap-1 text-muted">
            <span className="mr-2">{kindLabel(item)}</span>
            <ToolButton label="INFO" onClick={onToggleInfo} pressed={infoOpen} className="text-[11px] font-semibold">
              INFO
            </ToolButton>
            <ToolButton label="閉じる" onClick={onClose}>
              ×
            </ToolButton>
          </span>
        </div>
        <div className="flex min-h-0 flex-1">
          {src ? (
            <div className="min-h-0 min-w-0 flex-1">
              <ImageStage
                key={item.id}
                src={src}
                alt={item.title}
                initialSize={item.kind === 'image' && item.width && item.height ? { w: item.width, h: item.height } : null}
                view={view}
                offset={offset}
                onFitChange={setFitScale}
                onWheelStep={zoom}
                onPan={(o) => {
                  justPanned.current = true
                  setOffset(o)
                }}
                onPanEnd={() => setTimeout(() => (justPanned.current = false), 0)}
              />
            </div>
          ) : (
            <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-auto p-4">
              <Content item={item} />
            </div>
          )}
          {infoOpen && <InfoPane item={item} folderLabel={folderLabel} />}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border px-3 py-1.5 text-[11px] text-muted">
          <span className="flex min-w-0 items-center gap-1">
            {src && (
              <span className="flex shrink-0 items-center gap-0.5 text-[12px]">
                <ToolButton label="縮小" onClick={() => zoom(-1)}>
                  −
                </ToolButton>
                <span className="w-11 text-center tabular-nums">{Math.round(shownScale * 100)}%</span>
                <ToolButton label="拡大" onClick={() => zoom(1)}>
                  +
                </ToolButton>
                <ToolButton label="全体表示" onClick={() => setScale('fit')} pressed={view.scale === 'fit'}>
                  全体
                </ToolButton>
                <ToolButton label="回転" onClick={turn}>
                  ↻
                </ToolButton>
                <span className="mx-1 text-border">|</span>
              </span>
            )}
            <span data-testid="preview-meta" className="truncate">
              {metaLine(item)}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-[12px]">
            {item.kind === 'image' && item.imagePath && (
              <ToolButton label="保存" onClick={onSave}>
                保存
              </ToolButton>
            )}
            <ToolButton label="コピー" onClick={onCopy} className="text-accent">
              コピー
            </ToolButton>
          </span>
        </div>
      </div>
    </div>
  )
}
