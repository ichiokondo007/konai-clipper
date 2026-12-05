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

      if (e.key === 'Tab') return stop(), a.nextTab()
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
      // Space（プレビュー）は Task 11 でここに追加する。この Task では何も消費しない。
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
