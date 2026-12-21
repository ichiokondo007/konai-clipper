import { describe, expect, test, vi } from 'vitest'
import { DoubleTapDetector } from '../../src/main/hotkey/doubleTap'
import { hotkeyPlan } from '../../src/main/hotkey'
import type { Settings } from '@shared/types'

function make(): { d: DoubleTapDetector; count: () => number } {
  let n = 0
  return { d: new DoubleTapDetector(() => n++), count: () => n }
}

describe('DoubleTapDetector', () => {
  test('two clean shift taps within 300ms trigger', () => {
    const { d, count } = make()
    d.keyDown('shift', 0); d.keyUp('shift', 50); d.keyDown('shift', 200); d.keyUp('shift', 250)
    expect(count()).toBe(1)
  })
  test('gap over 300ms does not trigger', () => {
    const { d, count } = make()
    d.keyDown('shift', 0); d.keyUp('shift', 50); d.keyDown('shift', 400); d.keyUp('shift', 450)
    expect(count()).toBe(0)
  })
  test('a slow second tap starts a new sequence that can still complete', () => {
    const { d, count } = make()
    d.keyDown('shift', 0); d.keyUp('shift', 50); d.keyDown('shift', 400); d.keyUp('shift', 450)
    d.keyDown('shift', 500); d.keyUp('shift', 540)
    expect(count()).toBe(1)
  })
  test('other key between taps resets', () => {
    const { d, count } = make()
    d.keyDown('shift', 0); d.keyUp('shift', 50)
    d.keyDown('other', 80); d.keyUp('other', 100)
    d.keyDown('shift', 150); d.keyUp('shift', 200)
    expect(count()).toBe(0)
  })
  test('shift held while typing (Shift+A) does not count as a tap', () => {
    const { d, count } = make()
    d.keyDown('shift', 0); d.keyDown('other', 20); d.keyUp('other', 40); d.keyUp('shift', 60)
    d.keyDown('shift', 100); d.keyUp('shift', 150)
    expect(count()).toBe(0)
    d.keyDown('shift', 200); d.keyUp('shift', 250)
    expect(count()).toBe(1)
  })
  test('auto-repeat keydowns count as one press', () => {
    const { d, count } = make()
    d.keyDown('shift', 0); d.keyDown('shift', 30); d.keyDown('shift', 60); d.keyUp('shift', 90)
    expect(count()).toBe(0)
    d.keyDown('shift', 150); d.keyUp('shift', 200)
    expect(count()).toBe(1)
  })
  test('triple tap triggers once', () => {
    const { d, count } = make()
    for (const t of [0, 100, 200]) { d.keyDown('shift', t); d.keyUp('shift', t + 30) }
    expect(count()).toBe(1)
  })
})

describe('left/right shift', () => {
  test('pressing the other shift while one is held does not end the press early', () => {
    let n = 0
    const d = new DoubleTapDetector(() => n++)
    d.keyDown('shift', 0, 42); d.keyDown('shift', 10, 54); d.keyUp('shift', 20, 42)
    d.keyDown('shift', 30, 42) // still held right shift: not a new press
    d.keyUp('shift', 40, 42); d.keyUp('shift', 50, 54)
    expect(n).toBe(0) // a single press, one tap
    d.keyDown('shift', 100, 54); d.keyUp('shift', 140, 54)
    expect(n).toBe(1)
  })
})

describe('lazy uiohook', () => {
  test('loading the hotkey module and calling hotkeyPlan never loads uiohook-napi', async () => {
    vi.resetModules()
    vi.doMock('uiohook-napi', () => { throw new Error('uiohook-napi must not load') })
    const mod = await import('../../src/main/hotkey')
    expect(mod.hotkeyPlan({ hotkeyMode: 'accelerator' } as Settings, {}, 'linux')).toBe('accelerator')
    vi.doUnmock('uiohook-napi')
  })
})

describe('hotkeyPlan', () => {
  const s = (hotkeyMode: Settings['hotkeyMode']): Settings =>
    ({ theme: 'system', hotkeyMode, accelerator: 'CommandOrControl+Shift+V', maxItems: 1, maxDays: 1, paused: false, autostart: true, windowBounds: null, sidebarOpen: true, infoOpen: true, gnomeShortcutOffered: false, hotkeyNoticeShown: false })
  test('wayland registers nothing in either mode', () => {
    expect(hotkeyPlan(s('double-shift'), { XDG_SESSION_TYPE: 'wayland' }, 'linux')).toBe('none')
    expect(hotkeyPlan(s('accelerator'), { XDG_SESSION_TYPE: 'wayland' }, 'linux')).toBe('none')
  })
  test('x11 and windows use the selected mode', () => {
    expect(hotkeyPlan(s('double-shift'), { XDG_SESSION_TYPE: 'x11' }, 'linux')).toBe('uiohook')
    expect(hotkeyPlan(s('accelerator'), { XDG_SESSION_TYPE: 'x11' }, 'linux')).toBe('accelerator')
    expect(hotkeyPlan(s('double-shift'), {}, 'win32')).toBe('uiohook')
    expect(hotkeyPlan(s('accelerator'), {}, 'win32')).toBe('accelerator')
  })
})
