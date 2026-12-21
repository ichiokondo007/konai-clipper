import { useCallback, useEffect, useRef, useState } from 'react'
import { useSettings } from '../hooks/useSettings'
import { ConfirmDialog, trapTab } from './Dialog'
import { button, Section, type Ask, type Question } from './settings/common'
import { HotkeySection } from './settings/HotkeySection'
import { HistorySection } from './settings/HistorySection'
import { ClearSection } from './settings/ClearSection'
import { GeneralSection } from './settings/GeneralSection'

interface SettingsPanelProps {
  onClose: () => void
  platform: string
}

/**
 * 設定画面。タイトルバー（高さ 32px）の下を覆う。タイトルバーは見えたままなので、開いたままウィンドウを動かせる。
 * 節は <section> + <h2> で縦に並べる。Esc / 「← 戻る」で一覧に戻る。Tab はパネルの中で回す。
 * 確認ダイアログはパネルが 1 つだけ持ち、各節は ask() で使う。
 */
export function SettingsPanel({ onClose, platform }: SettingsPanelProps): React.JSX.Element {
  const { settings, update } = useSettings()
  const panelRef = useRef<HTMLDivElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const [question, setQuestion] = useState<(Question & { answer: (ok: boolean) => void }) | null>(null)
  const questionRef = useRef(question)
  questionRef.current = question
  const returnFocus = useRef<HTMLElement | null>(null)
  // 履歴を消した・戻したら増やす。履歴の件数を読み直させる（items:changed の届く順に頼らない）
  const [historyVersion, setHistoryVersion] = useState(0)
  const historyChanged = useCallback(() => setHistoryVersion((v) => v + 1), [])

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
    <div
      ref={panelRef}
      role="dialog"
      aria-label="設定"
      className="fixed inset-x-0 bottom-0 top-8 z-[50] flex flex-col overflow-y-auto bg-bg text-text"
    >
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
          <HistorySection settings={settings} update={update} ask={ask} version={historyVersion} />
        </Section>
        <Section id="settings-clear" title="履歴を消す">
          <ClearSection ask={ask} onChanged={historyChanged} />
        </Section>
        <Section id="settings-record" title="記録と表示">
          <GeneralSection settings={settings} update={update} />
        </Section>
      </div>
      {question && (
        <ConfirmDialog message={question.message} confirmLabel={question.confirmLabel} onConfirm={() => answer(true)} onClose={() => answer(false)} />
      )}
    </div>
  )
}
