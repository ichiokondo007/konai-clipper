import { useEffect } from 'react'

export const TOAST_MS = 5000

interface ToastProps {
  /** 同じ値の間はタイマーを保つ。新しい削除（別の id）が来るとタイマーが引き直される。 */
  id: number
  onUndo: () => void
  onExpire: () => void
}

export function Toast({ id, onUndo, onExpire }: ToastProps): React.JSX.Element {
  useEffect(() => {
    const t = setTimeout(onExpire, TOAST_MS)
    return () => clearTimeout(t)
  }, [id, onExpire])
  return (
    <div
      role="status"
      className="fixed bottom-10 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-border bg-surface px-4 py-2 text-[13px] text-text shadow-lg"
    >
      <span>削除しました</span>
      <button onClick={onUndo} className="font-medium text-accent hover:underline">
        元に戻す
      </button>
    </div>
  )
}
