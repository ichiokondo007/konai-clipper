import { describe, test, expect } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../../src/main/settings'

const tmp = (): string => join(mkdtempSync(join(tmpdir(), 'settings-')), 'settings.json')
const withJson = (v: unknown): string => {
  const f = tmp()
  writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v))
  return f
}

describe('settings', () => {
  test('loadSettings returns defaults when file is missing', () => {
    expect(loadSettings(tmp())).toEqual({
      theme: 'system', hotkeyMode: 'double-shift', accelerator: 'CommandOrControl+Shift+V',
      maxItems: 10000, maxDays: 90, paused: false, autostart: true
    })
  })

  test('fills missing keys and survives broken JSON', () => {
    expect(loadSettings(withJson({ theme: 'dark', maxDays: 7 }))).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark', maxDays: 7 })
    expect(loadSettings(withJson('{oops'))).toEqual(DEFAULT_SETTINGS)
    expect(loadSettings(withJson('[1,2]'))).toEqual(DEFAULT_SETTINGS)
    expect(loadSettings(withJson('null'))).toEqual(DEFAULT_SETTINGS)
  })

  test('maxItems/maxDays: integers clamped to >= 1, non-numbers fall back', () => {
    const s = loadSettings(withJson({ maxItems: 0, maxDays: -5 }))
    expect([s.maxItems, s.maxDays]).toEqual([1, 1])
    const f = loadSettings(withJson({ maxItems: 12.9, maxDays: 0.2 }))
    expect([f.maxItems, f.maxDays]).toEqual([12, 1])
    const bad = loadSettings(withJson({ maxItems: '5', maxDays: null }))
    expect([bad.maxItems, bad.maxDays]).toEqual([10000, 90])
    expect(loadSettings(withJson({ maxItems: 1e999 })).maxItems).toBe(10000) // Infinity は JSON で null になる
  })

  test('theme / hotkeyMode outside unions fall back; accelerator must be non-empty string', () => {
    const s = loadSettings(withJson({ theme: 'blue', hotkeyMode: 'x', accelerator: '  ' }))
    expect([s.theme, s.hotkeyMode, s.accelerator]).toEqual(['system', 'double-shift', 'CommandOrControl+Shift+V'])
    expect(loadSettings(withJson({ accelerator: 5 })).accelerator).toBe('CommandOrControl+Shift+V')
    expect(loadSettings(withJson({ accelerator: 'Alt+X', hotkeyMode: 'accelerator' }))).toMatchObject({
      accelerator: 'Alt+X', hotkeyMode: 'accelerator'
    })
  })

  test('non-boolean paused/autostart fall back', () => {
    const s = loadSettings(withJson({ paused: 'yes', autostart: 0 }))
    expect([s.paused, s.autostart]).toEqual([false, true])
  })

  test('saveSettings then loadSettings round-trips (creates parent dir)', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'settings-')), 'sub', 'settings.json')
    const s = { ...DEFAULT_SETTINGS, theme: 'light' as const, paused: true, maxItems: 5 }
    saveSettings(f, s)
    expect(loadSettings(f)).toEqual(s)
  })

  test('saveSettings overwrites atomically: no .tmp file is left behind and the old file is replaced whole', () => {
    const f = withJson({ theme: 'dark' })
    saveSettings(f, { ...DEFAULT_SETTINGS, theme: 'light' })
    expect(existsSync(`${f}.tmp`)).toBe(false)
    expect(JSON.parse(readFileSync(f, 'utf8')).theme).toBe('light')
  })
})
