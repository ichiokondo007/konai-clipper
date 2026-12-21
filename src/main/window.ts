import { app, BrowserWindow, nativeTheme, screen } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Settings, WindowBounds } from '@shared/types'
import { ToggleGuard } from './toggleGuard'
import { resourcePath } from './resources'

export type ResolvedTheme = 'dark' | 'light'

export const DEFAULT_SIZE = { width: 1000, height: 640 }
export const MIN_SIZE = { width: 640, height: 420 }
/** 画面上部のドラッグ用バーの高さ（px）。位置の復元では、このバーが画面に出ていることを条件にする */
export const BAR_HEIGHT = 32
const MIN_BAR_OVERLAP = 100
const SAVE_DEBOUNCE_MS = 500
/** 前面へ出そうとしてからこの時間内にもう一度切り替えられ、まだフォーカスが無ければ閉じる */
const FOCUS_RETRY_MS = 2000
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

function centerIn(area: WindowBounds): WindowBounds {
  return {
    x: Math.round(area.x + (area.width - DEFAULT_SIZE.width) / 2),
    y: Math.round(area.y + (area.height - DEFAULT_SIZE.height) / 2),
    width: DEFAULT_SIZE.width,
    height: DEFAULT_SIZE.height
  }
}

/**
 * 保存された位置を使えるならそれ（サイズは最小値まで引き上げ）、使えなければカーソルのある画面の中央に既定サイズ。
 * 使える = バーの帯が、どれか 1 つの作業領域に縦は完全に収まり、横は 100px 以上重なる。
 */
export function chooseBounds(saved: WindowBounds | null, workAreas: WindowBounds[], cursorArea: WindowBounds): WindowBounds {
  if (!saved) return centerIn(cursorArea)
  const b = {
    x: saved.x,
    y: saved.y,
    width: Math.max(saved.width, MIN_SIZE.width),
    height: Math.max(saved.height, MIN_SIZE.height)
  }
  const barVisible = workAreas.some((a) => {
    const inside = b.y >= a.y && b.y + BAR_HEIGHT <= a.y + a.height
    const overlap = Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x)
    return inside && overlap >= MIN_BAR_OVERLAP
  })
  return barVisible ? b : centerIn(cursorArea)
}

type ToggleState = { visible: boolean; focused: boolean; pinned: boolean; focusAttemptedRecently?: boolean }

/**
 * 呼び出しキー・トレイでの切り替え。固定表示中にほかのアプリへ移っていたら、閉じずに前面へ出す。
 * ただし直前に前面へ出そうとしたのにまだフォーカスが無い（OS が拒んだ）なら、押すたびに 'focus' で
 * 閉じられなくなるので閉じる。
 */
export function toggleAction(s: ToggleState): 'show' | 'hide' | 'focus' {
  if (!s.visible) return 'show'
  if (s.pinned && !s.focused && !s.focusAttemptedRecently) return 'focus'
  return 'hide'
}

/**
 * トレイのクリック。トレイを押すと先にウィンドウがフォーカスを失うので、固定表示中でも
 * 「たった今フォーカスを失った」ならフォーカスがあったものとして扱い、今まで通り閉じる。
 */
export function trayToggleAction(s: ToggleState & { blurredJustNow: boolean }): 'show' | 'hide' | 'focus' {
  return toggleAction({ ...s, focused: s.focused || s.blurredJustNow })
}

let win: BrowserWindow | null = null
let getTheme: () => ResolvedTheme = () => 'dark'
let quitting = false
let created = false
let pinned = false // memory only: every start is unpinned
let blurHideSuppressed = 0 // counter so nested/concurrent suppressBlurHide calls stay safe
let getSavedBounds: () => WindowBounds | null = () => null
let saveBounds: (b: WindowBounds) => void = () => {}
let saveTimer: ReturnType<typeof setTimeout> | null = null
let placedBounds: WindowBounds | null = null // where showWindow put the window; not a user choice, so not saved
const guard = new ToggleGuard()
const pinnedBlur = new ToggleGuard() // a blur while pinned (the window stays open)
const focusAttempt = new ToggleGuard(Date.now, FOCUS_RETRY_MS) // last 'focus' toggle (the OS may refuse it)

const alive = (): BrowserWindow | null => (win && !win.isDestroyed() ? win : null)

export function getWindow(): BrowserWindow | null {
  return alive()
}

export function setPinned(on: boolean): void {
  pinned = on
}

export function isPinned(): boolean {
  return pinned
}

/** `fn` の実行中（保存ダイアログなど）はフォーカスを失ってもウィンドウを閉じない。 */
export async function suppressBlurHide<T>(fn: () => Promise<T>): Promise<T> {
  blurHideSuppressed++
  try {
    return await fn()
  } finally {
    blurHideSuppressed--
  }
}

/** サイズ変更グリップから。最小サイズで止める */
export function resizeBy(dx: number, dy: number): void {
  const w = alive()
  if (!w) return
  const { width, height } = w.getBounds()
  w.setSize(Math.max(MIN_SIZE.width, Math.round(width + dx)), Math.max(MIN_SIZE.height, Math.round(height + dy)))
}

/** 見えているときだけ位置とサイズを保存する（隠れている間の座標は当てにならない） */
function flushBounds(): void {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  const w = alive()
  if (!w?.isVisible()) return
  const { x, y, width, height } = w.getBounds() // key order matters: updateSettings compares JSON
  const b = { x, y, width, height }
  // unmoved since showWindow placed it (e.g. centred because the saved monitor is gone): keep the saved position
  if (placedBounds && JSON.stringify(placedBounds) === JSON.stringify(b)) return
  placedBounds = null
  saveBounds(b)
}

function scheduleSaveBounds(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flushBounds, SAVE_DEBOUNCE_MS)
}

/** Pushes the resolved theme to the renderer and matches the window background (avoids a flash on show). */
export function applyTheme(): void {
  const w = alive()
  if (!w) return
  const theme = getTheme()
  w.setBackgroundColor(BG[theme])
  if (!w.webContents.isLoading()) w.webContents.send('theme:changed', theme)
}

export function sendToWindow(channel: string, payload?: unknown): void {
  const w = alive()
  if (w && !w.webContents.isLoading()) w.webContents.send(channel, ...(payload === undefined ? [] : [payload]))
}

let onHide: (() => void) | null = null
/** Called after the window hides (IPC hide, blur, toggle). */
export function setOnHide(fn: () => void): void {
  onHide = fn
}

export function createMainWindow(opts: {
  getTheme: () => ResolvedTheme
  getSavedBounds: () => WindowBounds | null
  saveBounds: (b: WindowBounds) => void
}): BrowserWindow {
  getTheme = opts.getTheme
  getSavedBounds = opts.getSavedBounds
  saveBounds = opts.saveBounds
  if (!created) {
    created = true // register process-wide listeners once
    app.on('before-quit', () => {
      quitting = true
      flushBounds()
    })
    nativeTheme.on('updated', applyTheme)
  }
  win = new BrowserWindow({
    width: DEFAULT_SIZE.width,
    height: DEFAULT_SIZE.height,
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    show: false,
    frame: false,
    resizable: true,
    maximizable: false, // double-clicking the drag bar would maximize, and the maximized bounds would be saved
    fullscreenable: false,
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
    if (pinned) {
      pinnedBlur.markBlurHide()
      return
    }
    if (blurHideSuppressed > 0) return
    if (alive()?.isVisible()) guard.markBlurHide()
    hideWindow()
  })
  win.on('move', scheduleSaveBounds)
  win.on('resize', scheduleSaveBounds)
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

function placeWindow(w: BrowserWindow): void {
  const cursorArea = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const workAreas = screen.getAllDisplays().map((d) => d.workArea)
  w.setBounds(chooseBounds(getSavedBounds(), workAreas, cursorArea))
  const { x, y, width, height } = w.getBounds() // what the window really got (the WM may adjust it)
  placedBounds = { x, y, width, height }
}

export function showWindow(): void {
  const w = alive()
  if (!w) return
  placeWindow(w) // best effort: Wayland/XWayland compositors may ignore the position
  applyTheme()
  w.show()
  w.focus()
  sendToWindow('window:shown')
}

export function hideWindow(): void {
  const w = alive()
  if (!w?.isVisible()) return
  try {
    flushBounds() // must run while visible (hidden bounds are unreliable)
  } catch {
    /* saving the position must never keep the window from hiding */
  }
  w.hide()
  onHide?.()
}

function runToggle(w: BrowserWindow, action: 'show' | 'hide' | 'focus'): void {
  if (action === 'show') showWindow()
  else if (action === 'hide') hideWindow()
  else {
    focusAttempt.markBlurHide()
    w.show()
    w.focus()
  }
}

export function toggleWindow(): void {
  const w = alive()
  if (!w) return
  runToggle(w, toggleAction({ visible: w.isVisible(), focused: w.isFocused(), pinned, focusAttemptedRecently: focusAttempt.shouldIgnore() }))
}

/** Tray click: toggles, except right after the window hid itself on blur (that blur was caused by this click). */
export function toggleWindowFromTray(): void {
  const w = alive()
  if (!w) return
  if (!w.isVisible() && guard.shouldIgnore()) return
  runToggle(
    w,
    trayToggleAction({
      visible: w.isVisible(),
      focused: w.isFocused(),
      pinned,
      blurredJustNow: pinnedBlur.shouldIgnore(),
      focusAttemptedRecently: focusAttempt.shouldIgnore()
    })
  )
}
