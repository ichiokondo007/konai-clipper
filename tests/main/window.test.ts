import { describe, test, expect, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, BrowserWindow: class {}, nativeTheme: {}, screen: {} }))
const { resolveTheme, isAllowedNavigation, chooseBounds, toggleAction, trayToggleAction } = await import('../../src/main/window')

describe('resolveTheme', () => {
  test('system follows the OS', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
  })
  test('explicit setting wins over the OS', () => {
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })
})

describe('isAllowedNavigation', () => {
  const dev = 'http://localhost:5173/'
  const file = 'file:///opt/app/out/renderer/index.html'
  test('allows the app page itself (hash ignored)', () => {
    expect(isAllowedNavigation(dev, dev)).toBe(true)
    expect(isAllowedNavigation(file + '#x', file)).toBe(true)
  })
  test('rejects other pages, files and external urls', () => {
    expect(isAllowedNavigation('https://example.com/', dev)).toBe(false)
    expect(isAllowedNavigation('file:///etc/passwd', file)).toBe(false)
    expect(isAllowedNavigation('file:///opt/app/out/renderer/other.html', file)).toBe(false)
    expect(isAllowedNavigation('http://localhost:5174/', dev)).toBe(false)
    expect(isAllowedNavigation('not a url', dev)).toBe(false)
  })
})

describe('chooseBounds', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 }
  const right = { x: 1920, y: 0, width: 1920, height: 1080 }
  test('chooseBounds: nothing saved centers default size on the cursor display', () => {
    expect(chooseBounds(null, [area, right], right)).toEqual({ x: 2380, y: 220, width: 1000, height: 640 })
  })
  test('chooseBounds: keeps saved bounds whose bar is on a display', () => {
    const b = { x: 100, y: 50, width: 800, height: 500 }
    expect(chooseBounds(b, [area], area)).toEqual(b)
  })
  test('chooseBounds: saved on a removed monitor falls back to center', () => {
    expect(chooseBounds({ x: 2000, y: 100, width: 800, height: 500 }, [area], area)).toEqual({ x: 460, y: 220, width: 1000, height: 640 })
  })
  test('chooseBounds: bar above the top edge falls back; bar mostly off to the side falls back', () => {
    expect(chooseBounds({ x: 100, y: -10, width: 800, height: 500 }, [area], area).y).toBe(220)
    expect(chooseBounds({ x: 1850, y: 100, width: 800, height: 500 }, [area], area).x).toBe(460)
  })
  test('chooseBounds: too small saved size is raised to the minimum', () => {
    expect(chooseBounds({ x: 10, y: 10, width: 100, height: 100 }, [area], area)).toEqual({ x: 10, y: 10, width: 640, height: 420 })
  })
  test('chooseBounds: bar overlapping exactly 100px horizontally is kept', () => {
    expect(chooseBounds({ x: 1820, y: 100, width: 800, height: 500 }, [area], area).x).toBe(1820)
  })
})

describe('toggleAction', () => {
  test('toggleAction', () => {
    expect(toggleAction({ visible: false, focused: false, pinned: false })).toBe('show')
    expect(toggleAction({ visible: true, focused: true, pinned: false })).toBe('hide')
    expect(toggleAction({ visible: true, focused: false, pinned: false })).toBe('hide')
    expect(toggleAction({ visible: true, focused: false, pinned: true })).toBe('focus')
    expect(toggleAction({ visible: true, focused: true, pinned: true })).toBe('hide')
  })
  test('pinned and unfocused right after a focus attempt (the OS refused focus) -> hide', () => {
    expect(toggleAction({ visible: true, focused: false, pinned: true, focusAttemptedRecently: true })).toBe('hide')
  })
  test('pinned and unfocused with no recent focus attempt -> focus', () => {
    expect(toggleAction({ visible: true, focused: false, pinned: true, focusAttemptedRecently: false })).toBe('focus')
  })
})

describe('trayToggleAction', () => {
  test('pinned and blurred just now (by the tray click itself) -> hide', () => {
    expect(trayToggleAction({ visible: true, focused: false, pinned: true, blurredJustNow: true })).toBe('hide')
  })
  test('pinned and blurred long ago (user was in another app) -> focus', () => {
    expect(trayToggleAction({ visible: true, focused: false, pinned: true, blurredJustNow: false })).toBe('focus')
  })
  test('otherwise same as toggleAction', () => {
    expect(trayToggleAction({ visible: false, focused: false, pinned: true, blurredJustNow: true })).toBe('show')
    expect(trayToggleAction({ visible: true, focused: true, pinned: false, blurredJustNow: false })).toBe('hide')
  })
  test('pinned, blurred long ago, but focus was just attempted (refused) -> hide', () => {
    expect(trayToggleAction({ visible: true, focused: false, pinned: true, blurredJustNow: false, focusAttemptedRecently: true })).toBe('hide')
  })
})
