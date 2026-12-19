import { app, Menu, nativeImage, Tray } from 'electron'
import { join } from 'node:path'
import type { Settings } from '@shared/types'

export interface TrayDeps {
  getSettings: () => Settings
  update: (patch: Partial<Settings>) => void
  show: () => void
  toggle: () => void
}

/** On GNOME the tray icon needs the AppIndicator/KStatusNotifierItem shell extension to be visible. */
export function createTray(deps: TrayDeps): { refresh: () => void } {
  // packaged: electron-builder extraResources puts them at <resources>/resources (outside the asar)
  const dir = app.isPackaged ? join(process.resourcesPath, 'resources') : join(app.getAppPath(), 'resources')
  // designed icons (scripts/generate-icons.sh): tray.ico on Windows; tray.png (+ tray@2x.png picked up automatically) elsewhere
  const icon = nativeImage.createFromPath(join(dir, process.platform === 'win32' ? 'tray.ico' : 'tray.png'))
  const tray = new Tray(icon)
  tray.setToolTip('konai-clipper')
  tray.on('click', deps.toggle)

  const refresh = (): void => {
    const s = deps.getSettings()
    const theme = (label: string, value: Settings['theme']): Electron.MenuItemConstructorOptions => ({
      label, type: 'radio', checked: s.theme === value, click: () => deps.update({ theme: value })
    })
    const hotkey = (label: string, value: Settings['hotkeyMode']): Electron.MenuItemConstructorOptions => ({
      label, type: 'radio', checked: s.hotkeyMode === value, click: () => deps.update({ hotkeyMode: value })
    })
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '開く', click: deps.show },
        { label: '記録を一時停止', type: 'checkbox', checked: s.paused, click: (i) => deps.update({ paused: i.checked }) },
        { label: 'テーマ', submenu: [theme('OS に従う', 'system'), theme('ダーク', 'dark'), theme('ライト', 'light')] },
        { label: '呼び出しキー', submenu: [hotkey('Shift 2回', 'double-shift'), hotkey('Ctrl+Shift+V', 'accelerator')] },
        { label: 'ログイン時に起動', type: 'checkbox', checked: s.autostart, click: (i) => deps.update({ autostart: i.checked }) },
        { type: 'separator' },
        { label: '終了', click: () => app.quit() }
      ])
    )
  }
  refresh()
  return { refresh }
}
