import { useCallback, useEffect, useState } from 'react'
import type { Settings, SettingsPatch } from '@shared/types'

/** 設定の現在値。ほかのウィンドウ・メイン側の変更（onSettingsChanged）にも追従する */
export function useSettings(): { settings: Settings | null; update: (p: SettingsPatch) => Promise<void> } {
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

  const update = useCallback(async (p: SettingsPatch): Promise<void> => {
    try {
      setSettings(await window.clipper.updateSettings(p))
    } catch (err) {
      console.error('settings update failed', err)
    }
  }, [])

  return { settings, update }
}
