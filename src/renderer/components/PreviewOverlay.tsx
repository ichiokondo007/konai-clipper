import type { Item } from '@shared/types'
import { highlighted } from '../lib/highlight'
import { kindLabel } from '../lib/kind'
import { relativeTime } from '../lib/time'

interface PreviewOverlayProps {
  item: Item
  onClose: () => void
  onCopy: () => void
  onPrev: () => void
  onNext: () => void
}

function imageFormat(path: string | null): string | null {
  const m = path?.match(/\.([A-Za-z0-9]+)$/)
  return m ? m[1].toUpperCase() : null
}

function metaLine(item: Item): string {
  const when = relativeTime(item.lastUsedAt, Date.now())
  const text = item.text ?? item.title
  switch (item.kind) {
    case 'image': {
      const size = item.width && item.height ? `${item.width}×${item.height}` : null
      return [size, imageFormat(item.imagePath), when].filter(Boolean).join(' · ')
    }
    case 'file':
      return `${item.filePaths?.length ?? 0} 件 · ${when}`
    case 'text':
    case 'code':
      return `${text.replace(/\r?\n$/, "").split(/\r?\n/).length} 行 · ${[...text].length} 文字 · ${when}`
    default:
      return `${kindLabel(item)} · ${when}`
  }
}

const mono = 'font-mono text-[13px] leading-[1.55] whitespace-pre-wrap break-all'

function Content({ item }: { item: Item }): React.JSX.Element {
  const text = item.text ?? item.title
  if (item.category === 'cli' && item.kind === 'text') return <pre className={`${mono} w-full`}>{text}</pre>
  switch (item.kind) {
    case 'image':
      return item.imagePath ? (
        <img
          src={window.clipper.fileUrl(item.imagePath)}
          alt={item.title}
          className="max-h-full max-w-full object-contain"
        />
      ) : (
        <div className="text-muted">画像が見つかりません</div>
      )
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

/** 案内文の一部。クリックでも操作できるが、フォーカスは奪わない（Space を効かせ続けるため）。 */
function Hint({ onClick, children }: { onClick: () => void; children: React.ReactNode }): React.JSX.Element {
  return (
    <span onMouseDown={(e) => e.preventDefault()} onClick={onClick} className="cursor-default hover:text-text">
      {children}
    </span>
  )
}

/** Quick Look 風のプレビュー。キー操作は useKeyboard が受け持つ（ここはクリックのみ）。 */
export function PreviewOverlay({ item, onClose, onCopy, onPrev, onNext }: PreviewOverlayProps): React.JSX.Element {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="プレビュー"
      data-testid="preview-backdrop"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-full w-full max-w-[920px] flex-col overflow-hidden rounded-xl border border-border bg-bg text-text shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2 text-[12.5px]">
          <span className="truncate font-semibold">{item.title}</span>
          <span className="shrink-0 text-muted">{kindLabel(item)}</span>
        </div>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
          <Content item={item} />
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2 text-[11px] text-muted">
          <span data-testid="preview-meta">{metaLine(item)}</span>
          <span className="flex items-center">
            <Hint onClick={onPrev}>←</Hint>
            <Hint onClick={onNext}>→ 前後</Hint>
            <span>&nbsp;·&nbsp;</span>
            <Hint onClick={onCopy}>Enter コピー</Hint>
            <span>&nbsp;·&nbsp;</span>
            <Hint onClick={onClose}>Esc 閉じる</Hint>
          </span>
        </div>
      </div>
    </div>
  )
}
