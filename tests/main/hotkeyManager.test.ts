import { describe, test, expect, vi } from 'vitest'
import { detectEnv, HotkeyManager, type HotkeyManagerDeps } from '../../src/main/hotkey/manager'
import { OWN_PATH, type GnomeShortcuts } from '../../src/main/hotkey/gnome'
import type { Settings } from '../../src/shared/types'

const base = { hotkeyMode: 'double-shift', accelerator: 'Control+Alt+V', gnomeShortcutOffered: false } as Settings

interface Rig {
  m: HotkeyManager
  settings: Settings
  toggle: ReturnType<typeof vi.fn>
  register: ReturnType<typeof vi.fn>
  gnome: Record<string, ReturnType<typeof vi.fn>>
}

function rig(opts: {
  env?: NodeJS.ProcessEnv
  registerOk?: boolean[]
  gnome?: Partial<Record<string, unknown>>
  command?: string | null
} = {}): Rig {
  const settings = { ...base }
  const toggle = vi.fn()
  const oks = [...(opts.registerOk ?? [])]
  const register = vi.fn(() => ({ ok: oks.length ? (oks.shift() as boolean) : true, dispose: vi.fn() }))
  const gnome = {
    available: vi.fn(async () => true),
    findOwn: vi.fn(async () => null),
    conflict: vi.fn(async () => null),
    register: vi.fn(async () => {}),
    registerDefault: vi.fn(async () => 'Control+Alt+V'),
    ensureOnStart: vi.fn(async () => ({ accelerator: null, offered: false })),
    ...opts.gnome
  } as Record<string, ReturnType<typeof vi.fn>>
  const deps: HotkeyManagerDeps = {
    getSettings: () => settings,
    updateSettings: (p) => Object.assign(settings, p),
    toggle,
    gnome: gnome as unknown as GnomeShortcuts,
    command: opts.command === undefined ? "'x' '--toggle'" : opts.command,
    register,
    env: opts.env ?? {},
    platform: 'linux'
  }
  return { m: new HotkeyManager(deps), settings, toggle, register, gnome }
}
const WAYLAND_GNOME = { XDG_SESSION_TYPE: 'wayland', XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }

describe('detectEnv', () => {
  test('four environments', () => {
    expect(detectEnv({}, 'win32', true)).toBe('native')
    expect(detectEnv({ XDG_SESSION_TYPE: 'x11' }, 'linux', true)).toBe('native')
    expect(detectEnv(WAYLAND_GNOME, 'linux', true)).toBe('gnome')
    expect(detectEnv({ XDG_SESSION_TYPE: 'wayland', XDG_CURRENT_DESKTOP: 'KDE' }, 'linux', true)).toBe('manual')
  })
  test('GNOME without working gsettings is manual', () => {
    expect(detectEnv(WAYLAND_GNOME, 'linux', false)).toBe('manual')
  })
})

describe('HotkeyManager', () => {
  test('ignores toggles while recording', () => {
    const { m, toggle } = rig()
    m.setRecording(true)
    m.onToggle()
    expect(toggle).not.toHaveBeenCalled()
    m.setRecording(false)
    m.onToggle()
    expect(toggle).toHaveBeenCalledTimes(1)
  })

  test('the registered native callback goes through onToggle', async () => {
    const { m, toggle, register } = rig()
    await m.start()
    const cb = register.mock.calls[0][1] as () => void
    m.setRecording(true)
    cb()
    expect(toggle).not.toHaveBeenCalled()
    m.setRecording(false)
    cb()
    expect(toggle).toHaveBeenCalledTimes(1)
  })

  test('native set taken keeps previous', async () => {
    const r = rig({ registerOk: [true, false, true] })
    await r.m.start()
    const res = await r.m.set('accelerator', 'Control+Shift+K')
    expect(res).toEqual({ ok: false, reason: 'taken' })
    expect(r.settings.hotkeyMode).toBe('double-shift')
    expect(r.settings.accelerator).toBe('Control+Alt+V')
    expect(r.register).toHaveBeenCalledTimes(3)
    expect((r.register.mock.calls[2][0] as Settings).hotkeyMode).toBe('double-shift')
  })

  test('native set success updates settings', async () => {
    const r = rig()
    await r.m.start()
    const res = await r.m.set('accelerator', 'Control+Shift+K')
    expect(res.ok).toBe(true)
    expect(r.settings).toMatchObject({ hotkeyMode: 'accelerator', accelerator: 'Control+Shift+K' })
  })

  test('gnome conflict with a custom binding passes its name', async () => {
    const r = rig({ env: WAYLAND_GNOME, gnome: { conflict: vi.fn(async () => ({ kind: 'custom' as const, name: 'ulancher' })) } })
    await r.m.start()
    expect(await r.m.set('accelerator', 'Control+Alt+U')).toEqual({ ok: false, reason: 'conflict', with: 'ulancher' })
    expect(r.gnome.register).not.toHaveBeenCalled()
  })

  test('S1 gnome conflict with a GNOME key passes a Japanese label, never the key id', async () => {
    const conflict = vi.fn(async () => ({ kind: 'gnome' as const, name: 'toggle-message-tray' }))
    const r = rig({ env: WAYLAND_GNOME, gnome: { conflict } })
    await r.m.start()
    expect(await r.m.set('accelerator', 'Super+V')).toEqual({ ok: false, reason: 'conflict', with: '通知一覧を開く' })
    conflict.mockResolvedValueOnce({ kind: 'gnome', name: 'some-unknown-key' })
    const res = await r.m.set('accelerator', 'Super+V')
    expect(res).toEqual({ ok: false, reason: 'conflict' })
    expect(JSON.stringify(res)).not.toContain('some-unknown-key')
  })

  test('gnome rejects double-shift', async () => {
    const r = rig({ env: WAYLAND_GNOME })
    await r.m.start()
    expect(await r.m.set('double-shift')).toEqual({ ok: false, reason: 'invalid' })
  })

  test('gnome set updates the adopted manual binding, not a new one', async () => {
    const manual = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/custom0/'
    const r = rig({
      env: WAYLAND_GNOME,
      gnome: {
        ensureOnStart: vi.fn(async () => ({ accelerator: 'Super+C', offered: false })),
        findOwn: vi.fn(async () => ({ path: manual, binding: '<Super>c', command: 'x' }))
      }
    })
    await r.m.start()
    expect(r.settings.accelerator).toBe('Super+C')
    const res = await r.m.set('accelerator', 'Control+Alt+B')
    expect(res.ok).toBe(true)
    expect(r.gnome.conflict).toHaveBeenCalledWith('Control+Alt+B', manual)
    expect(r.gnome.register).toHaveBeenCalledWith('Control+Alt+B', "'x' '--toggle'", manual)
  })

  test('gnome register rejection is unavailable', async () => {
    const r = rig({ env: WAYLAND_GNOME, gnome: { register: vi.fn(async () => { throw new Error('x') }) } })
    await r.m.start()
    expect(await r.m.set('accelerator', 'Control+Alt+B')).toEqual({ ok: false, reason: 'unavailable' })
  })

  test('status in gnome without binding', async () => {
    const r = rig({ env: WAYLAND_GNOME })
    await r.m.start()
    expect(r.m.status()).toMatchObject({ env: 'gnome', accelerator: null, ok: false, problem: 'gnome-missing' })
  })

  test('start in gnome records offered and accelerator', async () => {
    const r = rig({ env: WAYLAND_GNOME, gnome: { ensureOnStart: vi.fn(async () => ({ accelerator: 'Shift+Super+V', offered: true })) } })
    await r.m.start()
    expect(r.settings).toMatchObject({ gnomeShortcutOffered: true, accelerator: 'Shift+Super+V' })
    expect(r.m.status()).toMatchObject({ env: 'gnome', accelerator: 'Shift+Super+V', ok: true })
    expect(r.register).not.toHaveBeenCalled()
  })

  test('dev run: no registration, command is empty', async () => {
    const r = rig({ env: WAYLAND_GNOME, command: null })
    await r.m.start()
    expect(r.gnome.ensureOnStart).not.toHaveBeenCalled()
    expect(r.m.status().command).toBe('')
    expect(await r.m.set('accelerator', 'Control+Alt+B')).toEqual({ ok: false, reason: 'unavailable' })
  })

  test('reset native', async () => {
    const r = rig()
    await r.m.start()
    await r.m.set('accelerator', 'Control+Shift+K')
    const res = await r.m.reset()
    expect(res.ok && res.status.mode).toBe('double-shift')
  })

  test('reset gnome reuses the path; all conflicting is a conflict', async () => {
    const r = rig({ env: WAYLAND_GNOME })
    await r.m.start()
    expect((await r.m.reset()).ok).toBe(true)
    expect(r.gnome.registerDefault).toHaveBeenCalledWith("'x' '--toggle'", OWN_PATH)
    r.gnome.registerDefault.mockResolvedValueOnce(null)
    expect(await r.m.reset()).toEqual({ ok: false, reason: 'conflict' })
  })

  test('manual env registers nothing and reports the command', async () => {
    const r = rig({ env: { XDG_SESSION_TYPE: 'wayland', XDG_CURRENT_DESKTOP: 'KDE' } })
    await r.m.start()
    expect(r.register).not.toHaveBeenCalled()
    expect(r.m.status()).toMatchObject({ env: 'manual', accelerator: null, command: "'x' '--toggle'" })
  })
})
