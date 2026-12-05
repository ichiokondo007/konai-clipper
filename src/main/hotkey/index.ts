import { globalShortcut } from 'electron'
import { UiohookKey } from 'uiohook-napi'
import type { Settings } from '@shared/types'
import { DoubleTapDetector } from './doubleTap'

export type HotkeyPlan = 'uiohook' | 'accelerator' | 'none'

/** Wayland offers no global key capture to either mechanism, so nothing is registered there (use `--toggle` from an OS shortcut). */
export function hotkeyPlan(settings: Settings, env: NodeJS.ProcessEnv, platform: NodeJS.Platform): HotkeyPlan {
  if (platform === 'linux' && env['XDG_SESSION_TYPE'] === 'wayland') return 'none'
  return settings.hotkeyMode === 'double-shift' ? 'uiohook' : 'accelerator'
}

const isShift = (code: number): boolean => code === UiohookKey.Shift || code === UiohookKey.ShiftRight

/** Registers the configured hotkey and returns a function that undoes it. */
export function setupHotkey(settings: Settings, toggle: () => void, log: (...a: unknown[]) => void = () => {}): () => void {
  const plan = hotkeyPlan(settings, process.env, process.platform)
  if (plan === 'none') {
    log('hotkey: Wayland session, nothing registered; bind `konai-clipper --toggle` to an OS shortcut')
    return () => {}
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
      return () => {}
    }
    return () => globalShortcut.unregister(accel)
  }

  let disposed = false
  let stop: (() => void) | undefined
  import('uiohook-napi')
    .then(({ uIOhook }) => {
      if (disposed) return
      const det = new DoubleTapDetector(toggle)
      const kind = (code: number): 'shift' | 'other' => (isShift(code) ? 'shift' : 'other')
      const onDown = (e: { keycode: number }): void => det.keyDown(kind(e.keycode), Date.now())
      const onUp = (e: { keycode: number }): void => det.keyUp(kind(e.keycode), Date.now())
      uIOhook.on('keydown', onDown)
      uIOhook.on('keyup', onUp)
      uIOhook.start()
      stop = () => {
        uIOhook.off('keydown', onDown)
        uIOhook.off('keyup', onUp)
        uIOhook.stop()
      }
    })
    .catch((err) => log('hotkey: uiohook failed to start', err))
  return () => {
    disposed = true
    stop?.()
    stop = undefined
  }
}
