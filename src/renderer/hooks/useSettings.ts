import { useCallback, useEffect, useState } from 'react'
import type { Settings, SettingsPatch } from '@shared/types'

/**
 * 設定の現在値。ほかのウィンドウ・メイン側の変更（onSettingsChanged）にも追従する。
 * update は保存できたら true、できなければ false を返す（値は前のまま）。
 */
export function useSettings(): { settings: Settings | null; update: (p: SettingsPatch) => Promise<boolean> } {
  const [settings, setSettings] = useState<Settings | null>(null)

  useEffect(() => {
    let stale = false
    window.clipper
      .getSettings()
      .then((s) => {
        if (!stale) setSettings(s)
      })
      .catch((err) => console.error('settings failed', err))
    const off = window.clipper.onSettingsChanged((s) => setSettings(s))
    return () => {
      stale = true
      off()
    }
  }, [])

  const update = useCallback(async (p: SettingsPatch): Promise<boolean> => {
    try {
      setSettings(await window.clipper.updateSettings(p))
      return true
    } catch (err) {
      console.error('settings update failed', err)
      return false
    }
  }, [])

  return { settings, update }
}
