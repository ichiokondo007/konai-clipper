import { app, BrowserWindow, nativeTheme, screen } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Settings } from '@shared/types'
import { ToggleGuard } from './toggleGuard'
import { resourcePath } from './resources'

export type ResolvedTheme = 'dark' | 'light'

const WIDTH = 1000
const HEIGHT = 640
const BG: Record<ResolvedTheme, string> = { dark: '#1b1c22', light: '#f6f6f9' } // theme.css --bg

export function resolveTheme(setting: Settings['theme'], systemDark: boolean): ResolvedTheme {
  return setting === 'system' ? (systemDark ? 'dark' : 'light') : setting
}

/** アプリ自身のページ（ハッシュ違いは同一とみなす）以外への遷移は許可しない。 */
export function isAllowedNavigation(url: string, appUrl: string): boolean {
  try {
    const a = new URL(url)
    const b = new URL(appUrl)
    a.hash = ''
    b.hash = ''
    return a.href === b.href
  } catch {
    return false
  }
}

let win: BrowserWindow | null = null
let getTheme: () => ResolvedTheme = () => 'dark'
let quitting = false
let created = false
const guard = new ToggleGuard()

const alive = (): BrowserWindow | null => (win && !win.isDestroyed() ? win : null)

/** Pushes the resolved theme to the renderer and matches the window background (avoids a flash on show). */
export function applyTheme(): void {
  const w = alive()
  if (!w) return
  const theme = getTheme()
  w.setBackgroundColor(BG[theme])
  if (!w.webContents.isLoading()) w.webContents.send('theme:changed', theme)
}

export function sendToWindow(channel: string): void {
  const w = alive()
  if (w && !w.webContents.isLoading()) w.webContents.send(channel)
}

export function createMainWindow(opts: { getTheme: () => ResolvedTheme }): BrowserWindow {
  getTheme = opts.getTheme
  if (!created) {
    created = true // register process-wide listeners once
    app.on('before-quit', () => {
      quitting = true
    })
    nativeTheme.on('updated', applyTheme)
  }
  win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    show: false,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: BG[getTheme()],
    // Linux: window/taskbar icon (Windows takes it from the exe, which electron-builder builds from build/icon.ico)
    icon: resourcePath('icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.on('blur', () => {
    if (alive()?.isVisible()) guard.markBlurHide()
    hideWindow()
  })
  win.on('close', (e) => {
    if (quitting) return
    e.preventDefault()
    hideWindow()
  })
  win.webContents.on('did-finish-load', () => {
    const theme = getTheme()
    win?.webContents.send('theme:changed', theme)
  })
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  const indexHtml = join(__dirname, '../renderer/index.html')
  const appUrl = devUrl ?? pathToFileURL(indexHtml).href
  win.webContents.on('will-navigate', (e, url) => {
    if (!isAllowedNavigation(url, appUrl)) e.preventDefault()
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (devUrl) win.loadURL(devUrl)
  else win.loadFile(indexHtml)
  return win
}

function centerOnCursorDisplay(w: BrowserWindow): void {
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  w.setBounds({
    x: Math.round(workArea.x + (workArea.width - WIDTH) / 2),
    y: Math.round(workArea.y + (workArea.height - HEIGHT) / 2),
    width: WIDTH,
    height: HEIGHT
  })
}

export function showWindow(): void {
  const w = alive()
  if (!w) return
  centerOnCursorDisplay(w) // best effort: Wayland/XWayland compositors may ignore the position
  applyTheme()
  w.show()
  w.focus()
  sendToWindow('window:shown')
}

export function hideWindow(): void {
  const w = alive()
  if (w?.isVisible()) w.hide()
}

export function toggleWindow(): void {
  if (alive()?.isVisible()) hideWindow()
  else showWindow()
}

/** Tray click: toggles, except right after the window hid itself on blur (that blur was caused by this click). */
export function toggleWindowFromTray(): void {
  if (!alive()?.isVisible() && guard.shouldIgnore()) return
  toggleWindow()
}
