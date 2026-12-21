import { app, BrowserWindow, clipboard, ClipboardItem, dialog, nativeTheme } from 'electron'
import { appendFileSync, mkdirSync } from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Settings } from '@shared/types'
import { needsX11Relaunch, parseArgs, relaunchSpec } from './args'
import { createLaunchQueue } from './secondInstance'
import { setAutostart } from './autostart'
import { ClipboardWatcher } from './clipboard/watcher'
import { readFilePaths } from './clipboard/files'
import { electronClipboardPort } from './clipboard/port'
import { readSnapshot } from './clipboard/snapshot'
import { writeItem } from './clipboard/writer'
import { execGsettings, GnomeShortcuts, quoteCommand } from './hotkey/gnome'
import { setupHotkey } from './hotkey'
import { HotkeyManager } from './hotkey/manager'
import { openDb } from './db/connection'
import { nativeImageOps } from './images/native-ops'
import { imageSignature } from './images/signature'
import { ImageStore } from './images/store'
import { registerIpc } from './ipc'
import { FolderRepository } from './items/folders'
import { ItemRepository } from './items/repository'
import { prune, retentionPreview } from './items/retention'
import { dataPaths } from './paths'
import { registerClipProtocol, registerClipScheme } from './protocol'
import { loadSettings, trySaveSettings } from './settings'
import { createTray } from './tray'
import {
  applyTheme,
  createMainWindow,
  getWindow,
  hideWindow,
  isPinned,
  resizeBy,
  resolveTheme,
  sendToWindow,
  setOnHide,
  setPinned,
  showWindow,
  suppressBlurHide,
  toggleWindow,
  toggleWindowFromTray
} from './window'

// KONAI_DEBUG=<file>: append lifecycle events to that file (stdout is detached after the x11 relaunch)
const debugFile = process.env['KONAI_DEBUG']
const debug = (...a: unknown[]): void => {
  if (!debugFile) return
  try {
    appendFileSync(debugFile, `${a.join(' ')}\n`)
  } catch {
    /* the debug hook must never throw */
  }
}
const HOUR_MS = 3_600_000
const TRAY_KEYS: (keyof Settings)[] = ['theme', 'paused', 'autostart']

/** GNOME に登録する起動コマンド。開発実行では null（KONAI_SHORTCUT_TEST=1 のときだけ確認用に登録する） */
function launchCommand(): string | null {
  if (process.env['APPIMAGE']) return quoteCommand([process.env['APPIMAGE'], '--toggle'])
  if (app.isPackaged) return quoteCommand([process.execPath, '--toggle'])
  if (process.env['KONAI_SHORTCUT_TEST'] === '1') return quoteCommand([process.execPath, app.getAppPath(), '--toggle'])
  return null
}

registerClipScheme() // must run before app ready
const launches = createLaunchQueue<string[]>()

function start(): void {
  const paths = dataPaths(app.getPath('userData'))
  mkdirSync(app.getPath('userData'), { recursive: true })
  let settings = loadSettings(paths.settings)

  const db = openDb(paths.db)
  const repo = new ItemRepository(db)
  const folders = new FolderRepository(db)
  const images = new ImageStore({ images: paths.images, thumbs: paths.thumbs }, nativeImageOps)
  registerClipProtocol({ imagesDir: paths.images, thumbsDir: paths.thumbs })

  const runRetention = (): void => {
    try {
      const s = settings
      images.remove([...repo.purgeDeleted(), ...prune(db, Date.now(), { maxItems: s.maxItems, maxDays: s.maxDays })])
    } catch (err) {
      debug('retention failed', err)
    }
  }
  runRetention()
  const retentionTimer = setInterval(runRetention, HOUR_MS)

  const notifyChanged = (): void => sendToWindow('items:changed')
  const port = electronClipboardPort(clipboard, ClipboardItem)
  const watcher = new ClipboardWatcher({
    port,
    repo,
    read: (p, sig) => readSnapshot(p, { readFiles: (types) => readFilePaths(p, process.platform, { types }), images, imageSignature: sig }),
    onChange: () => {
      debug('clipboard item recorded')
      notifyChanged()
    },
    imageSignature,
    isPaused: () => settings.paused
  })
  watcher.start()

  // tray・IPC・ウィンドウ（位置の保存）から共用。値が変わらないキーでは副作用を起こさない
  const updateSettings = (patch: Partial<Settings>): void => {
    const prev = settings
    const next = { ...settings, ...patch }
    const changed = (Object.keys(patch) as (keyof Settings)[]).filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(next[k]))
    if (changed.length === 0) return
    settings = next
    trySaveSettings(paths.settings, settings, (err) => debug('save settings failed', err)) // keep the in-memory value
    if (changed.includes('theme')) applyTheme()
    if (changed.includes('autostart')) applyAutostart()
    if (changed.some((k) => TRAY_KEYS.includes(k))) tray.refresh()
    if (changed.some((k) => k !== 'windowBounds')) sendToWindow('settings:changed', settings)
    if (changed.includes('maxItems') || changed.includes('maxDays')) {
      runRetention()
      notifyChanged()
    }
  }

  createMainWindow({
    getTheme: () => resolveTheme(settings.theme, nativeTheme.shouldUseDarkColors),
    getSavedBounds: () => settings.windowBounds,
    saveBounds: (b) => updateSettings({ windowBounds: b }) // not a TRAY_KEY: the tray is not rebuilt
  })
  // 既存行の種別を 1 バッチずつ埋める（起動を止めない）
  const backfill = (filled: number): void => {
    setImmediate(() => {
      try {
        const n = repo.backfillCategories()
        if (n > 0) return backfill(filled + n)
        if (filled > 0) notifyChanged()
      } catch (err) {
        debug('backfill failed', err)
      }
    })
  }
  backfill(0)
  // 画像の保存。ダイアログでフォーカスが外れてもウィンドウを閉じない
  const saveImageAs = async (srcPath: string, defaultName: string): Promise<'saved' | 'canceled' | 'failed'> => {
    try {
      let dir: string
      try {
        dir = app.getPath('pictures')
      } catch {
        dir = app.getPath('home')
      }
      const opts: Electron.SaveDialogOptions = {
        defaultPath: join(dir, defaultName),
        filters: [{ name: 'PNG', extensions: ['png'] }],
        properties: ['showOverwriteConfirmation']
      }
      const win = getWindow()
      const res = await suppressBlurHide(() => (win ? dialog.showSaveDialog(win, opts) : dialog.showSaveDialog(opts)))
      if (res.canceled || !res.filePath) return 'canceled'
      await copyFile(srcPath, res.filePath)
      return 'saved'
    } catch (err) {
      debug('save image failed', err)
      return 'failed'
    }
  }
  // 呼び出し（ホットキー・--toggle・トレイ）はすべて manager.onToggle を通す。IPC もここを通す
  const hotkeys = new HotkeyManager({
    getSettings: () => settings,
    updateSettings,
    toggle: toggleWindow,
    gnome: process.platform === 'linux' ? new GnomeShortcuts(execGsettings) : null,
    command: launchCommand(),
    register: (s, toggle) => setupHotkey(s, toggle, debug)
  })
  setOnHide(() => hotkeys.setRecording(false)) // 隠す（IPC・ぼかし・切り替え）で記録中の保護を解除

  // hotkey:* は start() の完了を待って答える。start はトレイ作成後に呼ぶので、待ち合わせは先に作っておく
  let releaseHotkeys!: () => void
  const hotkeysReady = new Promise<void>((r) => (releaseHotkeys = r))

  registerIpc({
    repo,
    folders,
    watcher,
    writeItem: (item) => writeItem(item, { port, platform: process.platform }),
    hideWindow,
    getSettings: () => settings,
    notifyChanged,
    updateSettings,
    setPinned,
    isPinned,
    resizeBy,
    saveImageAs,
    hotkeys,
    hotkeysReady,
    retentionPreview: (maxItems, maxDays) => retentionPreview(db, Date.now(), { maxItems, maxDays })
  })

  const applyAutostart = (): void => {
    if (app.isPackaged) setAutostart(settings.autostart) // dev runs would register the bare electron binary
  }
  const tray = createTray({
    getSettings: () => settings,
    update: updateSettings,
    show: showWindow,
    toggle: () => hotkeys.onToggle(toggleWindowFromTray),
    openSettings: () => {
      showWindow()
      sendToWindow('settings:open')
    }
  })
  applyAutostart()
  hotkeys
    .start()
    .catch((err) => debug('hotkey start failed', err))
    .finally(releaseHotkeys)

  launches.attach((argv) => {
    debug('second-instance argv', argv.slice(1).join(' '))
    if (parseArgs(argv).toggle) {
      hotkeys.onToggle()
      debug('toggled, visible=' + (BrowserWindow.getAllWindows()[0]?.isVisible() ?? 'n/a'))
    } else showWindow()
  })
  app.on('window-all-closed', () => {}) // tray-resident: never quit on last window
  app.on('quit', () => {
    hotkeys.dispose()
    watcher.stop()
    clearInterval(retentionTimer)
    try {
      db.sqlite.close()
    } catch {
      /* already closed */
    }
  })

  if (!parseArgs(process.argv).hidden) showWindow()
  debug('ready', paths.db)
}

if (!app.requestSingleInstanceLock()) {
  // Another instance holds the lock; Electron forwards our argv (e.g. --toggle) to it. Never relaunch here.
  debug('lock denied, forwarding to running instance')
  app.quit()
} else if (needsX11Relaunch(process.platform, process.env, process.argv)) {
  app.releaseSingleInstanceLock()
  const spec = relaunchSpec(process.argv, process.env, process.execPath)
  debug('relaunching under x11:', spec.execPath, spec.args.join(' '))
  // Electron's browser process cannot FUSE-mount (fusermount fails with EPERM under its no_new_privs), so the relaunched
  // AppImage must extract itself instead of mounting. Slower, but only when the x11 flag was not already passed
  // (the .desktop entry and the autostart entry pass it, so normal starts never get here).
  if (process.env.APPIMAGE) process.env.APPIMAGE_EXTRACT_AND_RUN = '1'
  app.relaunch(spec)
  app.exit(0)
} else {
  // Registered before ready so a launch forwarded while we are still starting is queued, not lost.
  app.on('second-instance', (_e, argv) => launches.push(argv))
  app.whenReady().then(start)
}
