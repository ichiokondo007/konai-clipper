import { describe, test, expect, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, BrowserWindow: class {}, nativeTheme: {}, screen: {} }))
const { resolveTheme, isAllowedNavigation } = await import('../../src/main/window')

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
