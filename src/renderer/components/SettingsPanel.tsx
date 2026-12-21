import { useCallback, useEffect, useRef, useState } from 'react'
import type { HotkeySetResult, HotkeyStatus, Settings, SettingsPatch, ThemeSetting } from '@shared/types'
import { displayAccelerator } from '@shared/shortcut'
import { LIMITS } from '@shared/limits'
import { useSettings } from '../hooks/useSettings'
import { ConfirmDialog, trapTab } from './Dialog'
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

const field =
  'rounded-md border border-border bg-bg px-2 py-1 text-[13px] text-text outline-none focus:border-accent focus-visible:ring-1 focus-visible:ring-accent'
const choice = 'accent-accent focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent'

/** 件数は 3 桁区切りで出す */
const count = (n: number): string => n.toLocaleString('ja-JP')

interface Question {
  message: string
  confirmLabel: string
}
/** 確認ダイアログを出し、押されたほうを返す（true: 実行 / false: キャンセル） */
type Ask = (q: Question) => Promise<boolean>

interface SectionProps {
  settings: Settings | null
  update: (p: SettingsPatch) => Promise<void>
}

function HotkeySection({ platform, settings }: { platform: string; settings: Settings | null }): React.JSX.Element {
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
              className={choice}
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
              className={choice}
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

type LimitKey = 'maxItems' | 'maxDays'

interface LimitFieldProps {
  id: LimitKey
  label: string
  unit: string
  value: string
  note: string | undefined
  onChange: (v: string) => void
  onCommit: () => void
}

function LimitField({ id, label, unit, value, note, onChange, onCommit }: LimitFieldProps): React.JSX.Element {
  const [min, max] = LIMITS[id]
  const inputId = `settings-${id}`
  const noteId = `${inputId}-note`
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <label htmlFor={inputId}>{label}</label>
        <input
          id={inputId}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          value={value}
          aria-describedby={note ? noteId : undefined}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onCommit}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
            e.preventDefault()
            onCommit()
          }}
          className={`${field} w-24 text-right`}
        />
        <span>{unit}</span>
      </div>
      <p id={noteId} role="status" className="min-h-[1em] text-[12px] text-muted">
        {note ?? ''}
      </p>
    </div>
  )
}

/** 件数・日数の上限。確定（Enter / フォーカスを外す）までは何も呼ばない */
function HistorySection({ settings, update, ask }: SectionProps & { ask: Ask }): React.JSX.Element {
  const [draft, setDraft] = useState<Record<LimitKey, string>>({ maxItems: '', maxDays: '' })
  const [note, setNote] = useState<Partial<Record<LimitKey, string>>>({})
  const [total, setTotal] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const busy = useRef(false)
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const savedItems = settings?.maxItems
  const savedDays = settings?.maxDays
  useEffect(() => {
    if (savedItems === undefined || savedDays === undefined) return
    setDraft({ maxItems: String(savedItems), maxDays: String(savedDays) })
  }, [savedItems, savedDays])

  useEffect(() => {
    let stale = false
    const load = (): void => {
      window.clipper
        .historyCount()
        .then((n) => {
          if (!stale) setTotal(n)
        })
        .catch((err) => console.error('history count failed', err))
    }
    load()
    const off = window.clipper.onItemsChanged(load)
    return () => {
      stale = true
      off()
    }
  }, [])

  const setDraftOf = (key: LimitKey, v: string): void => setDraft((o) => ({ ...o, [key]: v }))
  const setNoteOf = (key: LimitKey, v: string | undefined): void => setNote((o) => ({ ...o, [key]: v }))
  /** 保存されている値に戻す（確認でキャンセルした・失敗した） */
  const revert = (key: LimitKey): void => {
    const cur = settingsRef.current
    if (cur) setDraftOf(key, String(cur[key]))
    setNoteOf(key, undefined)
  }

  const commit = async (key: LimitKey): Promise<void> => {
    const cur = settingsRef.current
    if (!cur || busy.current) return
    const raw = draft[key]
    const [min, max] = LIMITS[key]
    const n = Number(raw)
    const valid = raw.trim() !== '' && Number.isFinite(n)
    const value = valid ? Math.min(max, Math.max(min, Math.trunc(n))) : min
    const clamped = !valid || n < min || n > max
    setNoteOf(key, clamped ? `${min}〜${max} の範囲にしました` : undefined)
    setDraftOf(key, String(value))
    setFailed(false)
    if (value === cur[key]) return
    busy.current = true
    try {
      const next = { maxItems: cur.maxItems, maxDays: cur.maxDays, [key]: value }
      const lost = await window.clipper.retentionPreview(next.maxItems, next.maxDays)
      if (lost > 0) {
        const ok = await ask({
          message: `今ある履歴のうち ${count(lost)} 件が削除されます。ピンとスニペットは残ります。`,
          confirmLabel: '削除して変更'
        })
        if (!ok) return revert(key)
      }
      await update({ [key]: value })
    } catch (err) {
      console.error('limit update failed', err)
      revert(key)
      setFailed(true)
    } finally {
      busy.current = false
    }
  }

  const fieldProps = (key: LimitKey): Pick<LimitFieldProps, 'id' | 'value' | 'note' | 'onChange' | 'onCommit'> => ({
    id: key,
    value: draft[key],
    note: note[key],
    onChange: (v) => {
      setDraftOf(key, v)
      setNoteOf(key, undefined)
    },
    onCommit: () => void commit(key)
  })

  return (
    <div className="flex flex-col gap-2 text-[13px]">
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        <LimitField label="保存する件数" unit="件" {...fieldProps('maxItems')} />
        <LimitField label="保存する日数" unit="日" {...fieldProps('maxDays')} />
      </div>
      {failed && (
        <p role="alert" className="text-[12.5px] text-danger">
          {FAILED_TEXT}
        </p>
      )}
      <p className="text-[12.5px] text-muted">
        {total === null ? '\u00a0' : `いま ${count(total)} 件（ピンとスニペットは数に含めず、消えません）`}
      </p>
    </div>
  )
}

interface ClearPreviewState {
  keyword: string
  count: number
  samples: string[]
}

/** キーワードに一致する履歴（ピン・スニペット以外）を消す。消したあとはトーストで戻せる */
function ClearSection({ ask, onUndoable }: { ask: Ask; onUndoable: (message: string, undo: () => void) => void }): React.JSX.Element {
  const [keyword, setKeyword] = useState('')
  const [preview, setPreview] = useState<ClearPreviewState | null>(null)
  const [version, setVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => window.clipper.onItemsChanged(() => setVersion((v) => v + 1)), [])
  useEffect(() => {
    let stale = false
    const t = setTimeout(() => {
      window.clipper
        .clearPreview(keyword)
        .then((p) => {
          if (!stale) setPreview({ keyword, ...p })
        })
        .catch((err) => console.error('clear preview failed', err))
    }, 200)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [keyword, version])

  // 一致件数が今のキーワードのものになるまでは押せない（表示と違う件数を消さない）
  const ready = preview !== null && preview.keyword === keyword
  const n = preview?.count ?? 0

  const clear = async (): Promise<void> => {
    if (!ready || n === 0 || busy) return
    setFailed(false)
    if (keyword.trim() === '') {
      const ok = await ask({ message: `履歴 ${count(n)} 件をすべて消します。ピンとスニペットは残ります。`, confirmLabel: '消す' })
      if (!ok) return
    }
    setBusy(true)
    try {
      const ids = await window.clipper.clearHistory(keyword)
      if (ids.length > 0) {
        onUndoable(`${count(ids.length)} 件を消しました`, () => {
          window.clipper.restoreMany(ids).catch((err) => console.error('restore failed', err))
        })
      }
    } catch (err) {
      console.error('clear history failed', err)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-2 text-[13px]">
      <input
        type="text"
        aria-label="消す履歴のキーワード"
        placeholder="キーワード（空ならすべて）"
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
        onKeyDown={(e) => {
          // 一覧の検索欄と同じく、文字があれば Esc はまず消すだけ（設定は閉じない）
          if (e.key !== 'Escape' || !keyword || e.nativeEvent.isComposing || e.keyCode === 229) return
          e.preventDefault()
          e.stopPropagation()
          setKeyword('')
        }}
        className={`${field} w-full`}
      />
      <div role="status" className="min-h-[1.25em] text-[12.5px] text-muted">
        {preview && (
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0">一致: {count(preview.count)} 件</span>
            {preview.samples.length > 0 && (
              <span className="min-w-0 truncate">
                例:{' '}
                {preview.samples.slice(0, 3).map((t, i) => (
                  <span key={i}>{`「${t}」`}</span>
                ))}
              </span>
            )}
          </span>
        )}
      </div>
      <div>
        <button type="button" disabled={!ready || n === 0 || busy} onClick={() => void clear()} className={button}>
          {count(n)} 件を消す
        </button>
      </div>
      {failed && (
        <p role="alert" className="text-[12.5px] text-danger">
          消せませんでした
        </p>
      )}
    </div>
  )
}

const THEMES: { value: ThemeSetting; label: string }[] = [
  { value: 'system', label: 'OS に従う' },
  { value: 'dark', label: 'ダーク' },
  { value: 'light', label: 'ライト' }
]

/** 一時停止・テーマ・自動起動。押したらすぐ反映する */
function RecordSection({ settings, update }: SectionProps): React.JSX.Element {
  if (!settings) return <p className="text-[12.5px] text-muted">読み込み中…</p>
  return (
    <div className="flex flex-col gap-2.5 text-[13px]">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={settings.paused} onChange={(e) => void update({ paused: e.target.checked })} className={choice} />
        記録を一時停止（コピーしても履歴に残しません）
      </label>
      <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <legend className="float-left mr-4">テーマ</legend>
        {THEMES.map((t) => (
          <label key={t.value} className="flex items-center gap-2">
            <input
              type="radio"
              name="theme"
              checked={settings.theme === t.value}
              onChange={() => void update({ theme: t.value })}
              className={choice}
            />
            {t.label}
          </label>
        ))}
      </fieldset>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={settings.autostart} onChange={(e) => void update({ autostart: e.target.checked })} className={choice} />
        ログイン時に起動
      </label>
    </div>
  )
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="border-b border-border pb-1 text-[13px] font-semibold">
        {title}
      </h2>
      {children}
    </section>
  )
}

/** 設定画面（全画面）。節は <section> + <h2> で縦に並べる。Esc / 「← 戻る」で一覧に戻る */
export function SettingsPanel({ onClose, onUndoable, platform }: SettingsPanelProps): React.JSX.Element {
  const { settings, update } = useSettings()
  const panelRef = useRef<HTMLDivElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const [question, setQuestion] = useState<(Question & { answer: (ok: boolean) => void }) | null>(null)
  const questionRef = useRef(question)
  questionRef.current = question
  const returnFocus = useRef<HTMLElement | null>(null)

  const ask = useCallback<Ask>(
    (q) =>
      new Promise((resolve) => {
        returnFocus.current = document.activeElement as HTMLElement | null
        setQuestion({ ...q, answer: resolve })
      }),
    []
  )
  const answer = (ok: boolean): void => {
    const q = questionRef.current
    if (!q) return
    questionRef.current = null
    setQuestion(null)
    returnFocus.current?.focus()
    q.answer(ok)
  }

  useEffect(() => {
    backRef.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing || e.keyCode === 229) return
      if (questionRef.current) return // 確認ダイアログが自分で扱う
      if (e.key === 'Escape') {
        e.preventDefault()
        closeRef.current()
      } else if (e.key === 'Tab') {
        trapTab(e, panelRef.current)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div ref={panelRef} role="dialog" aria-label="設定" className="fixed inset-0 z-[50] flex flex-col overflow-y-auto bg-bg text-text">
      <header className="flex items-center gap-3 border-b border-border px-4 py-2.5">
        <button ref={backRef} type="button" onClick={onClose} title="一覧に戻る（Esc）" className={button}>
          ← 戻る
        </button>
        <h1 className="text-[14px] font-semibold">設定</h1>
      </header>
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-6 p-4">
        <Section id="settings-hotkey" title="呼び出しキー">
          <HotkeySection platform={platform} settings={settings} />
        </Section>
        <Section id="settings-history" title="履歴">
          <HistorySection settings={settings} update={update} ask={ask} />
        </Section>
        <Section id="settings-clear" title="履歴を消す">
          <ClearSection ask={ask} onUndoable={onUndoable} />
        </Section>
        <Section id="settings-record" title="記録と表示">
          <RecordSection settings={settings} update={update} />
        </Section>
      </div>
      {question && (
        <ConfirmDialog message={question.message} confirmLabel={question.confirmLabel} onConfirm={() => answer(true)} onClose={() => answer(false)} />
      )}
    </div>
  )
}
