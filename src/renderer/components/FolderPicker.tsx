import { useEffect, useMemo, useRef, useState } from 'react'
import type { Folder, FolderResult } from '@shared/types'
import { folderTree, MAX_FOLDER_DEPTH, normalizeFolderName, type FolderNode } from '@shared/folder'
import { Dialog, FOLDER_ERROR_TEXT, SAVE_FAILED_TEXT } from './Dialog'

interface Props {
  title: string
  folders: Folder[]
  /** 最初に強調する区分。null（または見つからない区分）は「区分なし」 */
  initial: number | null
  onPick: (folderId: number | null) => void
  /** 名前は前後の空白を除いて渡す */
  onCreate: (name: string, parentId: number | null) => Promise<FolderResult>
  onClose: () => void
}

interface Row { id: number | null; name: string; depth: number }

const INDENT = 14
const button = 'rounded-md px-3 py-1 text-[12.5px] outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50'

/** スニペット登録 / 区分の変更で区分を選ぶ画面。ツリーは全部開いた状態で出す */
export function FolderPicker({ title, folders, initial, onPick, onCreate, onClose }: Props): React.JSX.Element {
  // ここで作った区分は、親の folders が読み直される前でもすぐ出す
  const [created, setCreated] = useState<Folder[]>([])
  const all = useMemo(() => [...folders, ...created.filter((c) => !folders.some((f) => f.id === c.id))], [folders, created])
  const rows = useMemo(() => {
    const out: Row[] = [{ id: null, name: '区分なし', depth: 0 }]
    const walk = (nodes: FolderNode[]): void => {
      for (const n of nodes) {
        out.push({ id: n.folder.id, name: n.folder.name, depth: n.depth })
        walk(n.children)
      }
    }
    walk(folderTree(all))
    return out
  }, [all])

  const [active, setActive] = useState<number | null>(initial)
  const index = Math.max(rows.findIndex((r) => r.id === active), 0)
  const current = rows[index]
  // 強調中の区分の中に作る。「区分なし」・3 段目は最上位
  const parent = current.id !== null && current.depth < MAX_FOLDER_DEPTH ? current : null

  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    listRef.current?.focus()
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (naming) inputRef.current?.focus()
  }, [naming])
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [index])

  const stopNaming = (): void => {
    setNaming(false)
    setName('')
    setError(null)
    listRef.current?.focus()
  }

  const create = (): void => {
    if (busy) return
    const n = normalizeFolderName(name)
    if (n === null) return setError(FOLDER_ERROR_TEXT.invalid)
    setBusy(true)
    onCreate(n, parent?.id ?? null)
      .then((res) => {
        if (!mounted.current) return
        if (!res.ok) {
          setError(FOLDER_ERROR_TEXT[res.reason])
          inputRef.current?.focus()
          return
        }
        setCreated((c) => [...c, res.folder])
        setActive(res.folder.id)
        stopNaming()
      })
      .catch((err) => {
        console.error('create folder failed', err)
        if (mounted.current) setError(SAVE_FAILED_TEXT)
      })
      .finally(() => {
        if (mounted.current) setBusy(false)
      })
  }

  const onListKey = (e: React.KeyboardEvent): void => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = Math.min(Math.max(index + (e.key === 'ArrowDown' ? 1 : -1), 0), rows.length - 1)
      setActive(rows[next].id)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (!e.repeat) onPick(current.id)
    }
  }

  return (
    <Dialog label={title} onClose={onClose}>
      <h2 className="mb-3 text-[13px] font-semibold">{title}</h2>
      <div
        ref={listRef}
        role="listbox"
        aria-label="区分"
        aria-activedescendant={`folder-option-${current.id ?? 'none'}`}
        tabIndex={0}
        onKeyDown={onListKey}
        className="max-h-[240px] overflow-auto rounded-md border border-border bg-bg py-1 outline-none focus-visible:ring-1 focus-visible:ring-accent"
      >
        {rows.map((r, i) => (
          <div
            key={r.id ?? 'none'}
            id={`folder-option-${r.id ?? 'none'}`}
            role="option"
            aria-selected={i === index}
            onClick={() => setActive(r.id)}
            onDoubleClick={() => onPick(r.id)}
            title={r.name}
            className={`cursor-default select-none truncate py-1 pr-2 text-[12.5px] ${
              i === index ? 'bg-card text-text ring-1 ring-inset ring-accent' : 'text-text hover:bg-card'
            } ${r.id === null ? 'text-muted' : ''}`}
            style={{ paddingLeft: 10 + Math.max(r.depth - 1, 0) * INDENT }}
          >
            {r.name}
          </div>
        ))}
      </div>
      {naming ? (
        <div className="mt-3">
          <input
            ref={inputRef}
            aria-label="区分の名前"
            aria-invalid={error ? true : undefined}
            placeholder={parent ? `「${parent.name}」の中に作成` : '最上位に作成'}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setError(null)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Escape') {
                // ダイアログごとは閉じず、名前の入力だけやめる
                e.preventDefault()
                e.stopPropagation()
                stopNaming()
                return
              }
              if (e.key !== 'Enter') return
              e.preventDefault()
              create()
            }}
            className="w-full rounded-md border border-border bg-bg px-2.5 py-1.5 text-[13px] text-text outline-none focus:border-accent"
          />
          {error && (
            <p role="alert" className="mt-2 text-[12px] text-danger">
              {error}
            </p>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setNaming(true)}
          className="mt-2 rounded-md px-1 text-[12px] text-accent outline-none hover:underline focus-visible:ring-1 focus-visible:ring-accent"
        >
          {parent ? `新しい区分（${parent.name} の中）…` : '新しい区分…'}
        </button>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={`${button} border border-border text-text hover:bg-card`}>
          キャンセル
        </button>
        {naming ? (
          <button type="button" onClick={create} disabled={busy} className={`${button} bg-accent text-white hover:opacity-90`}>
            作成
          </button>
        ) : (
          <button type="button" onClick={() => onPick(current.id)} className={`${button} bg-accent text-white hover:opacity-90`}>
            決定
          </button>
        )}
      </div>
    </Dialog>
  )
}
