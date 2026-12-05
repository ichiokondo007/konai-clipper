import { describe, test, expect } from 'vitest'
import { needsX11Relaunch, parseArgs } from '../../src/main/args'

describe('parseArgs', () => {
  test('flags', () => {
    expect(parseArgs(['app', '--toggle'])).toEqual({ toggle: true, hidden: false })
    expect(parseArgs(['app', '--hidden'])).toEqual({ toggle: false, hidden: true })
    expect(parseArgs(['app'])).toEqual({ toggle: false, hidden: false })
  })
})

describe('needsX11Relaunch', () => {
  const wl = { XDG_SESSION_TYPE: 'wayland' }
  test('linux + wayland without the flag', () => {
    expect(needsX11Relaunch('linux', wl, ['electron', '.'])).toBe(true)
  })
  test('flag already present: no loop', () => {
    expect(needsX11Relaunch('linux', wl, ['electron', '.', '--ozone-platform=x11'])).toBe(false)
  })
  test('x11 session, other platforms', () => {
    expect(needsX11Relaunch('linux', { XDG_SESSION_TYPE: 'x11' }, ['e'])).toBe(false)
    expect(needsX11Relaunch('linux', {}, ['e'])).toBe(false)
    expect(needsX11Relaunch('win32', wl, ['e'])).toBe(false)
  })
})
