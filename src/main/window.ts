import { app, BrowserWindow, nativeTheme, screen } from 'electron'
import { join } from 'node:path'
import type { Settings } from '@shared/types'

export type ResolvedTheme = 'dark' | 'light'

const WIDTH = 1000
const HEIGHT = 640
const BG: Record<ResolvedTheme, string> = { dark: '#1b1c22', light: '#f6f6f9' } // theme.css --bg

export function resolveTheme(setting: Settings['theme'], systemDark: boolean): ResolvedTheme {
  return setting === 'system' ? (systemDark ? 'dark' : 'light') : setting
}

let win: BrowserWindow | null = null
let getTheme: () => ResolvedTheme = () => 'dark'
let quitting = false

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
  app.on('before-quit', () => {
    quitting = true
  })
  win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    show: false,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: BG[getTheme()],
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.on('blur', () => hideWindow())
  win.on('close', (e) => {
    if (quitting) return
    e.preventDefault()
    hideWindow()
  })
  win.webContents.on('did-finish-load', () => {
    const theme = getTheme()
    win?.webContents.send('theme:changed', theme)
  })
  nativeTheme.on('updated', applyTheme)
  if (process.env['ELECTRON_RENDERER_URL']) win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else win.loadFile(join(__dirname, '../renderer/index.html'))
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
