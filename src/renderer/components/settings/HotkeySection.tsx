import { useEffect, useState } from 'react'
import type { HotkeySetResult, HotkeyStatus, Settings } from '@shared/types'
import { displayAccelerator } from '@shared/shortcut'
import { ShortcutRecorder } from '../ShortcutRecorder'
import { button, choice, primaryButton } from './common'

const FAILED_TEXT = '設定できませんでした'

type Mode = HotkeyStatus['mode']
type Failure = Extract<HotkeySetResult, { ok: false }>

/**
 * 失敗の理由。何をしたときの失敗かで言い方を変える。
 * record: 記録したキー / radio: ラジオで「キーの組み合わせ」を選んだ（key はそのとき使おうとしたキーの表示）/ reset: 既定に戻す・登録する
 */
function failureText(r: Failure, action: { kind: 'record' } | { kind: 'radio'; key: string | null } | { kind: 'reset'; recorder: string }): string {
  switch (r.reason) {
    case 'conflict':
      if (r.with) return `GNOME の『${r.with}』と同じキーです。別のキーを選んでください`
      if (action.kind === 'reset') return `空いている既定のキーがありません。「${action.recorder}」で別のキーを選んでください`
      return 'GNOME のほかのショートカットと同じキーです。別のキーを選んでください'
    case 'taken':
      if (action.kind === 'radio') return `${action.key ?? 'このキー'} はほかのアプリが使っています。「変更」を押して別のキーを選んでください`
      return 'このキーはほかのアプリが使っています。別のキーを選んでください'
    case 'unavailable':
      return 'キーを登録できませんでした'
    default:
      return 'このキーは使えません'
  }
}

/** 呼び出しキー。環境ごとに、方式・記録・状態行・既定に戻す を出す */
export function HotkeySection({ platform, settings }: { platform: string; settings: Settings | null }): React.JSX.Element {
  const [status, setStatus] = useState<HotkeyStatus | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [copied, setCopied] = useState<'ok' | 'ng' | null>(null)
  // ラジオで選んだ方式。登録に失敗しても選んだほうを出したまま（記録の欄から別のキーを選べるように）。
  // 実際に動いている方式は status.mode のまま（状態行に出る）。成功したら status に合わせて null に戻す
  const [chosenMode, setChosenMode] = useState<Mode | null>(null)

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
  const apply = (p: Promise<HotkeySetResult>, action: Parameters<typeof failureText>[1]): void => {
    setFailure(null)
    p.then((r) => {
      if (r.ok) {
        setStatus(r.status)
        setChosenMode(null)
        setFailure(null)
      } else {
        setFailure(failureText(r, action))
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

  const missing = status.problem === 'gnome-missing'
  // GNOME で未登録のときは、登録されているように見せない（設定ファイルのキーも出さない）
  const accel = missing ? null : (status.accelerator ?? settings?.accelerator ?? null)
  const mode: Mode = status.env === 'native' ? (chosenMode ?? status.mode) : 'accelerator'
  const recorderLabel = missing ? 'キーを選んで登録' : '変更'
  const register = (): void => apply(window.clipper.resetHotkey(), { kind: 'reset', recorder: recorderLabel })
  const chooseMode = (m: Mode): void => {
    setChosenMode(m)
    if (m === 'double-shift') apply(window.clipper.setHotkey('double-shift'), { kind: 'record' })
    else {
      const key = settings?.accelerator ?? null
      apply(window.clipper.setHotkey('accelerator', settings?.accelerator), { kind: 'radio', key: key && displayAccelerator(key, platform) })
    }
  }
  const isDoubleShift = status.env === 'native' && status.mode === 'double-shift'
  let line: React.ReactNode = null
  if (status.ok) {
    line = isDoubleShift ? '✓ Shift を 2 回押すと呼び出せます' : accel ? `✓ ${displayAccelerator(accel, platform)} で呼び出せます` : null
  } else if (missing) {
    line = (
      <span className="flex flex-wrap items-center gap-2">
        呼び出しキーが登録されていません
        <button type="button" onClick={register} className={primaryButton}>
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
              checked={mode === 'double-shift'}
              onChange={() => chooseMode('double-shift')}
              className={choice}
            />
            Shift を 2 回
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="hotkey-mode"
              checked={mode === 'accelerator'}
              onChange={() => chooseMode('accelerator')}
              className={choice}
            />
            キーの組み合わせ
          </label>
        </fieldset>
      )}
      {status.env === 'gnome' && !missing && (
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
      {(status.env === 'gnome' || (status.env === 'native' && mode === 'accelerator')) && (
        <ShortcutRecorder
          value={accel}
          platform={platform}
          label={recorderLabel}
          onRecord={(a) => apply(window.clipper.setHotkey('accelerator', a), { kind: 'record' })}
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
      {/* 未登録のときは「登録する」と同じ動きになるので出さない */}
      {!missing && (
        <div>
          <button type="button" onClick={register} className={button}>
            既定に戻す
          </button>
        </div>
      )}
    </div>
  )
}
