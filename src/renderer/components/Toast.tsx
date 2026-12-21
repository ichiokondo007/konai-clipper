import { useEffect } from 'react'

export const TOAST_MS = 5000

interface ToastProps {
  /** 同じ値の間はタイマーを保つ。新しい削除（別の id）が来るとタイマーが引き直される。 */
  id: number
  /** 省略すると「元に戻す」ボタンなしのお知らせになる */
  onUndo?: () => void
  onExpire: () => void
  message?: string
  /** 別のトーストの上に重ねて表示する */
  stacked?: boolean
  /** onUndo のボタンの文言 */
  actionLabel?: string
  /** 表示しておく時間 */
  ms?: number
}

export function Toast({
  id,
  onUndo,
  onExpire,
  message = '削除しました',
  stacked = false,
  actionLabel = '元に戻す',
  ms = TOAST_MS
}: ToastProps): React.JSX.Element {
  useEffect(() => {
    const t = setTimeout(onExpire, ms)
    return () => clearTimeout(t)
  }, [id, onExpire, ms])
  return (
    <div
      role="status"
      className={`fixed z-[60] ${stacked ? 'bottom-24' : 'bottom-10'} left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-border bg-surface px-4 py-2 text-[13px] text-text shadow-lg`}
    >
      <span>{message}</span>
      {onUndo && (
        <button onClick={onUndo} className="rounded font-medium text-accent outline-none hover:underline focus-visible:ring-1 focus-visible:ring-accent">
          {actionLabel}
        </button>
      )}
    </div>
  )
}
