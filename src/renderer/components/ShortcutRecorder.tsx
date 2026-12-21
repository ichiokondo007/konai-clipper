import { useEffect, useRef, useState } from 'react'
import { KEY_ERROR_TEXT, displayAccelerator, fromKeyEvent } from '@shared/shortcut'

interface ShortcutRecorderProps {
  value: string | null
  platform: string
  onRecord: (accelerator: string) => void
  onCancel?: () => void
  /** 記録していないときのボタンの文言（既定は「変更」） */
  label?: string
}

/** 呼び出しキーの記録。「変更」を押してから、登録したいキーの組み合わせを押す */
export function ShortcutRecorder({ value, platform, onRecord, onCancel, label = '変更' }: ShortcutRecorderProps): React.JSX.Element {
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const onRecordRef = useRef(onRecord)
  const onCancelRef = useRef(onCancel)
  onRecordRef.current = onRecord
  onCancelRef.current = onCancel

  /** 記録をやめる（Esc・ほかの場所を押した・フォーカスが外れた） */
  const cancel = (): void => {
    setRecording(false)
    setError(null)
    onCancelRef.current?.()
  }

  useEffect(() => {
    if (!recording) return
    window.clipper.setRecording(true).catch((err) => console.error('setRecording failed', err))
    // ほかの場所を押したら記録をやめる（記録中のまま気づかずに次のキーを奪わない）
    const onPointer = (e: PointerEvent): void => {
      if (!buttonRef.current?.contains(e.target as Node)) cancel()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing || e.keyCode === 229) return
      // 記録中のキーは画面側の操作（Esc で閉じる・矢印で移動など）に渡さない
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.key === 'Escape') return cancel()
      const r = fromKeyEvent(e)
      if (r.ok) {
        setRecording(false)
        setError(null)
        onRecordRef.current(r.accelerator)
      } else if (r.reason === 'modifier-only') {
        setError(null)
      } else {
        setError(KEY_ERROR_TEXT[r.reason])
      }
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onPointer, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onPointer, true)
      window.clipper.setRecording(false).catch((err) => console.error('setRecording failed', err))
    }
  }, [recording])

  return (
    <div className="flex flex-wrap items-center gap-2">
      {value && (
        <kbd className="rounded-md border border-border bg-bg px-2 py-1 text-[12.5px] text-text">{displayAccelerator(value, platform)}</kbd>
      )}
      <button
        ref={buttonRef}
        type="button"
        onBlur={() => {
          // ほかのウィンドウへ移ったなどでフォーカスが外れたら記録をやめる
          if (recording) cancel()
        }}
        onClick={() => {
          setError(null)
          setRecording((r) => !r)
          if (recording) onCancelRef.current?.()
        }}
        aria-pressed={recording}
        className={`rounded-md border px-3 py-1 text-[12.5px] outline-none hover:bg-card focus-visible:ring-1 focus-visible:ring-accent ${
          recording ? 'border-accent text-accent' : 'border-border text-text'
        }`}
      >
        {recording ? 'キーを押してください（Esc で取消）' : label}
      </button>
      {error && (
        <p role="alert" className="basis-full text-[12px] text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
