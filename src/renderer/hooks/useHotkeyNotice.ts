import { useEffect, useRef } from 'react'
import type { HotkeyStatus } from '@shared/types'
import { displayAccelerator } from '@shared/shortcut'

export interface HotkeyNotice {
  message: string
  /** トーストのボタンの文言。押すと設定画面を開く */
  actionLabel: string
}

/** 初回のお知らせの文言。呼び出せる見込みのキーが無ければ「未登録」として設定へ誘う */
export function hotkeyNoticeText(status: HotkeyStatus, platform: string): HotkeyNotice {
  if (status.ok && status.env === 'native' && status.mode === 'double-shift') {
    return { message: '呼び出しキーは Shift 2 回です', actionLabel: '設定で変更' }
  }
  if (status.ok && status.accelerator) {
    return { message: `呼び出しキーは ${displayAccelerator(status.accelerator, platform)} です`, actionLabel: '設定で変更' }
  }
  return { message: '呼び出しキーが未登録です', actionLabel: '設定を開く' }
}

/**
 * 最初に一覧が見えたとき、まだ出していなければ呼び出しキーのお知らせを 1 回出す。
 * 隠れたまま起動した（ログイン時の起動など）ときは、最初に表示されるまで待つ。見えないうちに消えないように。
 */
export function useHotkeyNotice(show: (n: HotkeyNotice) => void, platform: string): void {
  const showRef = useRef(show)
  showRef.current = show
  // StrictMode の付け直しでも 1 回だけ読む。結果はいま付いているほうで受ける
  const started = useRef(false)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    const run = (): void => {
      if (started.current) return
      started.current = true
      window.clipper
        .getSettings()
        .then(async (s) => {
          // 本体は必ず true / false を返す。値が無いときは出さない（何度も出すよりよい）
          if (s.hotkeyNoticeShown !== false) return
          const status = await window.clipper.hotkeyStatus()
          if (!mounted.current) return
          showRef.current(hotkeyNoticeText(status, platform))
          await window.clipper.updateSettings({ hotkeyNoticeShown: true })
        })
        .catch((err) => console.error('hotkey notice failed', err))
    }
    if (document.visibilityState === 'visible') {
      run()
      return () => {
        mounted.current = false
      }
    }
    const off = window.clipper.onShown(run)
    return () => {
      mounted.current = false
      off()
    }
  }, [platform])
}
