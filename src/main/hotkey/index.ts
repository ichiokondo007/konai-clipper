import { globalShortcut } from 'electron'
import type { Settings } from '@shared/types'
import { DoubleTapDetector } from './doubleTap'

export type HotkeyPlan = 'uiohook' | 'accelerator' | 'none'

/** Wayland offers no global key capture to either mechanism, so nothing is registered there (use `--toggle` from an OS shortcut). */
export function hotkeyPlan(settings: Settings, env: NodeJS.ProcessEnv, platform: NodeJS.Platform): HotkeyPlan {
  if (platform === 'linux' && env['XDG_SESSION_TYPE'] === 'wayland') return 'none'
  return settings.hotkeyMode === 'double-shift' ? 'uiohook' : 'accelerator'
}

export interface HotkeyRegistration {
  /** false: the OS refused the key (or nothing is registered on this session) */
  ok: boolean
  dispose: () => void
}

/** Registers the configured hotkey; `dispose` undoes it. uiohook starts asynchronously, so it is reported ok unless it throws synchronously. */
export function setupHotkey(settings: Settings, toggle: () => void, log: (...a: unknown[]) => void = () => {}): HotkeyRegistration {
  const plan = hotkeyPlan(settings, process.env, process.platform)
  if (plan === 'none') {
    log('hotkey: Wayland session, nothing registered; bind `konai-clipper --toggle` to an OS shortcut')
    return { ok: false, dispose: () => {} }
  }
  if (plan === 'accelerator') {
    const accel = settings.accelerator
    let ok = false
    try {
      ok = globalShortcut.register(accel, toggle)
    } catch (err) {
      log('hotkey: invalid accelerator', accel, err)
    }
    if (!ok) {
      log('hotkey: could not register accelerator', accel)
      return { ok: false, dispose: () => {} }
    }
    return { ok: true, dispose: () => globalShortcut.unregister(accel) }
  }

  let disposed = false
  const ok = true
  let stop: (() => void) | undefined
  import('uiohook-napi')
    .then(({ uIOhook, UiohookKey }) => {
      if (disposed) return
      const det = new DoubleTapDetector(toggle)
      const kind = (code: number): 'shift' | 'other' =>
        code === UiohookKey.Shift || code === UiohookKey.ShiftRight ? 'shift' : 'other'
      const onDown = (e: { keycode: number }): void => det.keyDown(kind(e.keycode), Date.now(), e.keycode)
      const onUp = (e: { keycode: number }): void => det.keyUp(kind(e.keycode), Date.now(), e.keycode)
      uIOhook.on('keydown', onDown)
      uIOhook.on('keyup', onUp)
      // assign cleanup before start() so a partial start (start() throwing) is still undone on dispose
      stop = () => {
        uIOhook.off('keydown', onDown)
        uIOhook.off('keyup', onUp)
        try {
          uIOhook.stop()
        } catch {
          /* never started */
        }
      }
      try {
        uIOhook.start()
      } catch (err) {
        stop()
        stop = undefined
        throw err
      }
    })
    .catch((err) => log('hotkey: uiohook failed to start', err))
  return {
    ok,
    dispose: () => {
      disposed = true
      stop?.()
      stop = undefined
    }
  }
}
