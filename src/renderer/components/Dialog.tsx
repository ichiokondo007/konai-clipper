import { useEffect, useRef, useState } from 'react'
import type { FolderError } from '@shared/types'

export const FOLDER_ERROR_TEXT: Record<FolderError, string> = {
  invalid: '1〜40 文字で、/ は使えません',
  duplicate: '同じ名前の区分があります',
  depth: '区分は 3 段までです',
  missing: '区分が見つかりません'
}

/** 呼び出し自体が失敗したとき（理由が分からない）の文言 */
export const SAVE_FAILED_TEXT = '保存できませんでした'

const FOCUSABLE = 'input, button, select, textarea, [tabindex]:not([tabindex="-1"])'

/** ラジオは選ばれているもの（どれも選ばれていなければ先頭）だけを Tab で止める。グループ内は矢印キーで動く */
function tabStop(el: HTMLElement, all: HTMLElement[]): boolean {
  if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || !el.name) return true
  const group = all.filter((o): o is HTMLInputElement => o instanceof HTMLInputElement && o.type === 'radio' && o.name === el.name)
  return el.checked || (!group.some((o) => o.checked) && group[0] === el)
}

/** Tab / Shift+Tab のフォーカスを container の中でだけ回す */
export function trapTab(e: KeyboardEvent, container: HTMLElement | null): void {
  e.preventDefault()
  const all = [...(container?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => !el.hasAttribute('disabled'))
  const list = all.filter((el) => tabStop(el, all))
  if (list.length === 0) return
  const cur = document.activeElement
  const inCurGroup = (el: HTMLElement): boolean =>
    cur instanceof HTMLInputElement && cur.type === 'radio' && el instanceof HTMLInputElement && el.type === 'radio' && el.name === cur.name
  // 選ばれていないラジオにいるときは、同じグループの止まり位置にいるものとして数える
  const i = list.findIndex((el) => el === cur || inCurGroup(el))
  const next = e.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : (i + 1) % list.length
  list[next].focus()
}

interface DialogProps {
  label: string
  onClose: () => void
  children: React.ReactNode
}

/**
 * アプリ内モーダルの枠。背景クリックと Esc で閉じる。Tab は中でだけ回す。
 * グリッドのキー操作は App が dialogOpen を立てて止める（useKeyboard は Ctrl+B 以外を素通し）。
 */
export function Dialog({ label, onClose, children }: DialogProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Escape') {
        e.preventDefault()
        closeRef.current()
        return
      }
      if (e.key === 'Tab') trapTab(e, panelRef.current)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div
      data-testid="dialog-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed inset-0 z-[55] flex items-center justify-center bg-black/40 p-6"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="w-full max-w-[340px] rounded-lg border border-border bg-surface p-4 text-[13px] text-text shadow-lg"
      >
        {children}
      </div>
    </div>
  )
}

const button = 'rounded-md px-3 py-1 text-[12.5px] outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50'
const secondary = `${button} border border-border text-text hover:bg-card`
const primary = `${button} bg-accent text-white hover:opacity-90`

function Buttons({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="mt-4 flex justify-end gap-2">{children}</div>
}

interface NameDialogProps {
  title: string
  initial: string
  /** エラー文を返すと閉じずに表示する。null なら閉じる */
  onSubmit: (name: string) => Promise<string | null>
  onClose: () => void
}

export function NameDialog({ title, initial, onSubmit, onClose }: NameDialogProps): React.JSX.Element {
  const [name, setName] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const busyRef = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    inputRef.current?.focus()
    inputRef.current?.select()
    return () => {
      mounted.current = false
    }
  }, [])

  const submit = (): void => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    onSubmit(name)
      .then((err) => {
        if (!mounted.current) return // 返事の前に閉じられた（ウィンドウを開き直したなど）
        if (err === null) return onClose()
        setError(err)
        inputRef.current?.focus()
      })
      .catch((e) => {
        console.error('folder name failed', e)
        setError(SAVE_FAILED_TEXT)
      })
      .finally(() => {
        busyRef.current = false
        setBusy(false)
      })
  }

  return (
    <Dialog label={title} onClose={onClose}>
      <h2 className="mb-3 text-[13px] font-semibold">{title}</h2>
      <input
        ref={inputRef}
        aria-label="区分の名前"
        aria-invalid={error ? true : undefined}
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          setError(null)
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
          e.preventDefault()
          submit()
        }}
        className="w-full rounded-md border border-border bg-bg px-2.5 py-1.5 text-[13px] text-text outline-none focus:border-accent"
      />
      {error && (
        <p role="alert" className="mt-2 text-[12px] text-danger">
          {error}
        </p>
      )}
      <Buttons>
        <button type="button" onClick={onClose} className={secondary}>
          キャンセル
        </button>
        <button type="button" onClick={submit} disabled={busy} className={primary}>
          OK
        </button>
      </Buttons>
    </Dialog>
  )
}

interface ConfirmDialogProps {
  message: string
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
}

export function ConfirmDialog({ message, confirmLabel, onConfirm, onClose }: ConfirmDialogProps): React.JSX.Element {
  const confirmRef = useRef<HTMLButtonElement>(null)
  useEffect(() => confirmRef.current?.focus(), [])
  return (
    <Dialog label="確認" onClose={onClose}>
      <p className="leading-relaxed">{message}</p>
      <Buttons>
        <button type="button" onClick={onClose} className={secondary}>
          キャンセル
        </button>
        <button ref={confirmRef} type="button" onClick={onConfirm} className={primary}>
          {confirmLabel}
        </button>
      </Buttons>
    </Dialog>
  )
}
