import { useEffect, useRef, useState } from 'react'
import type { HotkeySetResult, HotkeyStatus } from '@shared/types'
import { displayAccelerator } from '@shared/shortcut'
import { useSettings } from '../hooks/useSettings'
import { ShortcutRecorder } from './ShortcutRecorder'

interface SettingsPanelProps {
  onClose: () => void
  /** 取り消せる操作をしたとき、お知らせ（取り消しつき）を出すための窓口（履歴の消去などで使う） */
  onUndoable: (message: string, undo: () => void) => void
  platform: string
}

const FAILED_TEXT = '設定できませんでした'

function failureText(r: Extract<HotkeySetResult, { ok: false }>): string {
  switch (r.reason) {
    case 'conflict':
      return r.with ? `GNOME の『${r.with}』と同じキーです。別のキーを選んでください` : '空いている既定のキーがありません。「変更」で別のキーを選んでください'
    case 'taken':
      return 'このキーはほかのアプリが使っています'
    case 'unavailable':
      return 'キーを登録できませんでした'
    default:
      return 'このキーは使えません'
  }
}

const button =
  'rounded-md border border-border px-3 py-1 text-[12.5px] text-text outline-none hover:bg-card focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50'

function HotkeySection({ platform }: { platform: string }): React.JSX.Element {
  const { settings } = useSettings()
  const [status, setStatus] = useState<HotkeyStatus | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [copied, setCopied] = useState<'ok' | 'ng' | null>(null)

  useEffect(() => {
    let stale = false
    window.clipper
      .hotkeyStatus()
      .then((s) => {
        if (!stale) setStatus(s)
      })
      .catch((err) => console.error('hotkey status failed', err))
    return () => {
      stale = true
    }
  }, [])

  /** 結果を反映する。成功なら返ってきた状態に差し替え、失敗なら前のキーのまま理由を出す */
  const apply = (p: Promise<HotkeySetResult>): void => {
    p.then((r) => {
      if (r.ok) {
        setStatus(r.status)
        setFailure(null)
      } else {
        setFailure(failureText(r))
      }
    }).catch((err) => {
      console.error('hotkey set failed', err)
      setFailure(FAILED_TEXT)
    })
  }

  const copy = (command: string): void => {
    navigator.clipboard
      .writeText(command)
      .then(() => setCopied('ok'))
      .catch(() => setCopied('ng'))
  }

  if (!status) return <p className="text-[12.5px] text-muted">読み込み中…</p>

  const accel = status.accelerator ?? settings?.accelerator ?? null
  const isDoubleShift = status.env === 'native' && status.mode === 'double-shift'
  let line: React.ReactNode = null
  if (status.ok) {
    line = isDoubleShift ? '✓ Shift を 2 回押すと呼び出せます' : accel ? `✓ ${displayAccelerator(accel, platform)} で呼び出せます` : null
  } else if (status.problem === 'gnome-missing') {
    line = (
      <span className="flex flex-wrap items-center gap-2">
        呼び出しキーが登録されていません
        <button type="button" onClick={() => apply(window.clipper.resetHotkey())} className={button}>
          登録する
        </button>
      </span>
    )
  } else if (status.problem === 'taken') {
    line = 'このキーはほかのアプリが使っています'
  } else {
    line = 'キーを登録できませんでした'
  }

  return (
    <div className="flex flex-col gap-3 text-[13px]">
      {status.env === 'native' && (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="sr-only">呼び出しキーの方式</legend>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="hotkey-mode"
              checked={status.mode === 'double-shift'}
              onChange={() => {
                setFailure(null)
                apply(window.clipper.setHotkey('double-shift'))
              }}
              className="accent-accent focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
            />
            Shift を 2 回
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="hotkey-mode"
              checked={status.mode === 'accelerator'}
              onChange={() => {
                setFailure(null)
                apply(window.clipper.setHotkey('accelerator', settings?.accelerator))
              }}
              className="accent-accent focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
            />
            キーの組み合わせ
          </label>
        </fieldset>
      )}
      {status.env === 'gnome' && (
        <p className="text-[12.5px] leading-relaxed text-muted">
          GNOME のキーボードショートカットに登録しています。Wayland では Shift 2 回は使えません。
        </p>
      )}
      {status.env === 'manual' && (
        <div className="flex flex-col gap-2">
          <p className="text-[12.5px] leading-relaxed text-muted">OS のキーボード設定で、次のコマンドをショートカットに登録してください。</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded-md border border-border bg-bg px-2 py-1 text-[12px]">{status.command}</code>
            <button type="button" onClick={() => copy(status.command)} className={button}>
              コピー
            </button>
            <span role="status" className="text-[12px] text-muted">
              {copied === 'ok' ? 'コピーしました' : copied === 'ng' ? 'コピーできませんでした' : ''}
            </span>
          </div>
        </div>
      )}
      {(status.env === 'gnome' || (status.env === 'native' && status.mode === 'accelerator')) && (
        <ShortcutRecorder
          value={accel}
          platform={platform}
          onRecord={(a) => {
            setFailure(null)
            apply(window.clipper.setHotkey('accelerator', a))
          }}
        />
      )}
      {line && (
        <p role="status" className={`text-[12.5px] ${status.ok ? 'text-text' : 'text-danger'}`}>
          {line}
        </p>
      )}
      {failure && (
        <p role="alert" className="text-[12.5px] text-danger">
          {failure}
        </p>
      )}
      <div>
        <button type="button" onClick={() => apply(window.clipper.resetHotkey())} className={button}>
          既定に戻す
        </button>
      </div>
    </div>
  )
}

/** 設定画面（全画面）。節は <section> + <h2> で縦に並べる */
export function SettingsPanel({ onClose, platform }: SettingsPanelProps): React.JSX.Element {
  const backRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    backRef.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Escape') {
        e.preventDefault()
        closeRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div role="dialog" aria-label="設定" className="fixed inset-0 z-[50] flex flex-col overflow-y-auto bg-bg text-text">
      <header className="flex items-center gap-3 border-b border-border px-4 py-2.5">
        <button ref={backRef} type="button" onClick={onClose} className={button}>
          ← 戻る
        </button>
        <h1 className="text-[14px] font-semibold">設定</h1>
      </header>
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-6 p-4">
        <section aria-labelledby="settings-hotkey" className="flex flex-col gap-3">
          <h2 id="settings-hotkey" className="text-[13px] font-semibold">
            呼び出しキー
          </h2>
          <HotkeySection platform={platform} />
        </section>
      </div>
    </div>
  )
}
