import { useEffect, useRef } from 'react'
import { moveSelection, type NavKey } from '../lib/gridNav'

export interface KeyboardActions {
  itemCount: number
  columns: number
  selectedIndex: number
  query: string
  isSearchFocused: () => boolean
  select: (index: number) => void
  copyAt: (index: number) => void
  deleteSelected: () => void
  focusSearch: () => void
  focusGrid: () => void
  clearQuery: () => void
  hideWindow: () => void
  nextTab: () => void
  toggleSidebar: () => void
  previewOpen: boolean
  canOpenPreview: () => boolean
  togglePreview: () => void
  closePreview: () => void
  stepPreview: (delta: -1 | 1) => void
  menuOpen: boolean
  openMenuAtSelection: () => void
  /** Ctrl+P: 選択中の項目のピンを切り替える（履歴タブ以外では何もしない） */
  togglePinSelected: () => void
  /** Ctrl+S: 履歴タブはスニペットに登録…、スニペットタブは区分を変更… */
  snippetSelected: () => void
  /** アプリ内ダイアログ・設定画面の表示中は Ctrl+B 以外のキーをグリッドへ渡さない */
  dialogOpen: boolean
  /** Ctrl+,: 設定画面を開く（検索欄・グリッド・プレビュー・メニューのどこからでも） */
  openSettings: () => void
}

const NAV: Record<string, NavKey> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  h: 'left', l: 'right', k: 'up', j: 'down'
}

/** ウィンドウ全体の keydown を、フォーカス位置（検索欄 / カード一覧）で振り分ける。 */
export function useKeyboard(actions: KeyboardActions): void {
  const ref = useRef(actions)
  ref.current = actions

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing || e.keyCode === 229) return // IME 変換中はキーを奪わない
      const a = ref.current
      const inSearch = a.isSearchFocused()
      const stop = (): void => e.preventDefault()

      // サイドバーの開閉は、検索欄・メニュー・プレビューのどこにフォーカスがあっても効く
      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'b') return stop(), e.repeat ? undefined : a.toggleSidebar()

      // ダイアログ表示中のキーはダイアログ自身が扱う
      if (a.dialogOpen) return

      if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.key === ',') return stop(), e.repeat ? undefined : a.openSettings()

      // 右クリックメニュー表示中は、キーをメニュー（ContextMenu）が受け取る。グリッドへは渡さない
      if (a.menuOpen) return

      if (a.previewOpen) {
        // プレビュー表示中はキーをすべてプレビューに振り向ける（他のキーは無視）
        if (e.ctrlKey || e.metaKey || e.altKey) return
        if (e.key === 'Tab') return stop()
        if (e.key === 'Escape') return stop(), a.closePreview()
        if (e.key === ' ') return stop(), e.repeat ? undefined : a.closePreview()
        if (e.key === 'Enter') return stop(), a.copyAt(a.selectedIndex)
        if (e.key === 'ArrowLeft' || e.key === 'h') return stop(), a.stepPreview(-1)
        if (e.key === 'ArrowRight' || e.key === 'l') return stop(), a.stepPreview(1)
        return
      }

      // Ctrl+P / Ctrl+S は検索欄でもグリッドでも効く
      if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        const k = e.key.toLowerCase()
        if (k === 'p') return stop(), e.repeat ? undefined : a.togglePinSelected()
        if (k === 's') return stop(), e.repeat ? undefined : a.snippetSelected()
      }

      if (e.key === 'Tab') return stop(), a.nextTab()
      if ((e.key === 'F10' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) || e.key === 'ContextMenu') {
        stop()
        if (!inSearch && a.itemCount > 0) a.openMenuAtSelection()
        return
      }
      if (e.altKey && /^[1-9]$/.test(e.key)) {
        stop()
        const i = Number(e.key) - 1
        if (i < a.itemCount) a.copyAt(i)
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return

      if (inSearch) {
        if (e.key === 'ArrowDown') return stop(), a.focusGrid()
        if (e.key === 'Enter') return stop(), a.copyAt(a.selectedIndex)
        if (e.key === 'Escape') return stop(), a.query ? a.clearQuery() : a.hideWindow()
        return // hjkl などの文字入力は検索欄にそのまま渡す
      }

      if (e.key === 'Escape') return stop(), a.hideWindow()
      if (e.key === '/') return stop(), a.focusSearch()
      if (e.key === 'Enter') return stop(), a.copyAt(a.selectedIndex)
      if (e.key === 'Delete') return stop(), e.repeat ? undefined : a.deleteSelected()
      if (e.key === ' ' && a.canOpenPreview()) return stop(), e.repeat ? undefined : a.togglePreview()
      const dir = NAV[e.key]
      if (dir) {
        stop()
        a.select(moveSelection(a.selectedIndex, dir, a.columns, a.itemCount))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
