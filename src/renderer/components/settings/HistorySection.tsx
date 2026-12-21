import { useEffect, useRef, useState } from 'react'
import { LIMITS } from '@shared/limits'
import { SAVE_FAILED_TEXT, count, field, type Ask, type SectionProps } from './common'

type LimitKey = 'maxItems' | 'maxDays'

/** 欄の下の一言。error は赤で出す（保存の失敗・数字でない） */
interface Note {
  text: string
  error?: boolean
}

const NOT_A_NUMBER_TEXT = '数字を入れてください'

interface LimitFieldProps {
  id: LimitKey
  label: string
  unit: string
  value: string
  note: Note | undefined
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
          aria-invalid={note?.error ? true : undefined}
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
      <p id={noteId} role="status" className={`min-h-[1em] text-[12px] ${note?.error ? 'text-danger' : 'text-muted'}`}>
        {note?.text ?? ''}
      </p>
    </div>
  )
}

/** 件数・日数の上限。確定（Enter / フォーカスを外す）までは何も呼ばない */
/** version が変わると（この画面で履歴を消した・戻した）件数を読み直す */
export function HistorySection({ settings, update, ask, version = 0 }: SectionProps & { ask: Ask; version?: number }): React.JSX.Element {
  const [draft, setDraft] = useState<Record<LimitKey, string>>({ maxItems: '', maxDays: '' })
  const [note, setNote] = useState<Partial<Record<LimitKey, Note>>>({})
  const [total, setTotal] = useState<number | null>(null)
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
  }, [version])

  const setDraftOf = (key: LimitKey, v: string): void => setDraft((o) => ({ ...o, [key]: v }))
  const setNoteOf = (key: LimitKey, v: Note | undefined): void => setNote((o) => ({ ...o, [key]: v }))
  /** 保存されている値に戻す（確認でキャンセルした・数字でない・保存できなかった） */
  const revert = (key: LimitKey, why?: Note): void => {
    const cur = settingsRef.current
    if (cur) setDraftOf(key, String(cur[key]))
    setNoteOf(key, why)
  }

  const commit = async (key: LimitKey): Promise<void> => {
    const cur = settingsRef.current
    if (!cur || busy.current) return
    const raw = draft[key]
    const n = Number(raw)
    // 空・数字でないものは丸めずに元へ戻す（確認なしに上限を最小にしない）
    if (raw.trim() === '' || !Number.isFinite(n)) return revert(key, { text: NOT_A_NUMBER_TEXT, error: true })
    const [min, max] = LIMITS[key]
    const value = Math.min(max, Math.max(min, Math.trunc(n)))
    setNoteOf(key, n < min || n > max ? { text: `${min}〜${max} の範囲にしました` } : undefined)
    setDraftOf(key, String(value))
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
      if (!(await update({ [key]: value }))) revert(key, { text: SAVE_FAILED_TEXT, error: true })
    } catch (err) {
      console.error('limit update failed', err)
      revert(key, { text: SAVE_FAILED_TEXT, error: true })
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
      <p className="text-[12.5px] text-muted">
        {total === null ? '\u00a0' : `いま ${count(total)} 件（ピンとスニペットは数に含めず、消えません）`}
      </p>
    </div>
  )
}
