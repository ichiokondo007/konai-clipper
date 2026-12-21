import { useEffect, useRef, useState } from 'react'
import { UNDO_WINDOW_MS } from '@shared/limits'
import { button, count, dangerButton, field, type Ask } from './common'

interface ClearPreviewState {
  keyword: string
  count: number
  samples: string[]
}

/** 消した直後の一言。undo: 戻せる / done: 戻した / failed: 消せなかった・戻せなかった */
type Result = { kind: 'undo'; ids: number[] } | { kind: 'done' } | { kind: 'failed'; text: string }

/** 「元に戻しました」を出しておく時間 */
const DONE_MS = 3000

/**
 * キーワードに一致する履歴（ピン・スニペット以外）を消す。
 * 消したあとは、本体が戻せるあいだ（60 秒）ボタンの下に「元に戻す」を出す。キーボードでもすぐ押せるようフォーカスを移す。
 */
export function ClearSection({ ask, onChanged }: { ask: Ask; onChanged?: () => void }): React.JSX.Element {
  const [keyword, setKeyword] = useState('')
  const [preview, setPreview] = useState<ClearPreviewState | null>(null)
  const [version, setVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  const keywordRef = useRef<HTMLInputElement>(null)

  useEffect(() => window.clipper.onItemsChanged(() => setVersion((v) => v + 1)), [])
  /** 消した・戻したあとは自分で読み直す（items:changed がいつ届くかに頼らない） */
  const reload = (): void => {
    setVersion((v) => v + 1)
    onChanged?.()
  }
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

  // 戻せる時間・「元に戻しました」の時間が過ぎたら消す。次の消去で置き換わるとタイマーも引き直す
  useEffect(() => {
    if (result === null || result.kind === 'failed') return
    const t = setTimeout(() => setResult(null), result.kind === 'undo' ? UNDO_WINDOW_MS : DONE_MS)
    return () => clearTimeout(t)
  }, [result])
  useEffect(() => {
    if (result?.kind === 'undo') undoRef.current?.focus()
  }, [result])

  // 一致件数が今のキーワードのものになるまでは押せない（表示と違う件数を消さない）
  const ready = preview !== null && preview.keyword === keyword
  const n = preview?.count ?? 0

  const clear = async (): Promise<void> => {
    if (!ready || n === 0 || busy) return
    if (keyword.trim() === '') {
      const ok = await ask({ message: `履歴 ${count(n)} 件をすべて消します。ピンとスニペットは残ります。`, confirmLabel: '消す' })
      if (!ok) return
    }
    setBusy(true)
    try {
      const ids = await window.clipper.clearHistory(keyword)
      setPreview(null) // 消した後の件数が届くまで、古い件数で押させない
      setResult(ids.length > 0 ? { kind: 'undo', ids } : null)
      reload()
    } catch (err) {
      console.error('clear history failed', err)
      setResult({ kind: 'failed', text: '消せませんでした' })
    } finally {
      setBusy(false)
    }
  }

  const undo = (ids: number[]): void => {
    keywordRef.current?.focus() // ボタンが消えてもフォーカスが迷子にならないように
    window.clipper
      .restoreMany(ids)
      .then(() => {
        setResult({ kind: 'done' })
        reload()
      })
      .catch((err) => {
        console.error('restore failed', err)
        setResult({ kind: 'failed', text: '元に戻せませんでした' })
      })
  }

  return (
    <div className="flex flex-col gap-2 text-[13px]">
      <input
        ref={keywordRef}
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
        <button type="button" disabled={!ready || n === 0 || busy} onClick={() => void clear()} className={dangerButton}>
          {count(n)} 件を消す
        </button>
      </div>
      <div role="status" className="min-h-[1.75em] text-[12.5px]">
        {result?.kind === 'undo' && (
          <span className="flex flex-wrap items-center gap-2">
            {count(result.ids.length)} 件を消しました
            <button ref={undoRef} type="button" onClick={() => undo(result.ids)} className={button}>
              元に戻す
            </button>
          </span>
        )}
        {result?.kind === 'done' && '元に戻しました'}
        {result?.kind === 'failed' && <span className="text-danger">{result.text}</span>}
      </div>
    </div>
  )
}
