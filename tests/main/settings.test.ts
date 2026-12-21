import { describe, test, expect } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, clampLimit, loadSettings, saveSettings, trySaveSettings } from '../../src/main/settings'

const tmp = (): string => join(mkdtempSync(join(tmpdir(), 'settings-')), 'settings.json')
const withJson = (v: unknown): string => {
  const f = tmp()
  writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v))
  return f
}

describe('settings', () => {
  test('loadSettings returns defaults when file is missing', () => {
    expect(loadSettings(tmp())).toEqual({
      theme: 'system', hotkeyMode: 'double-shift', accelerator: 'Control+Alt+V',
      maxItems: 10000, maxDays: 90, paused: false, autostart: true,
      windowBounds: null, sidebarOpen: true, infoOpen: true,
      gnomeShortcutOffered: false, hotkeyNoticeShown: false
    })
  })

  test('fills missing keys and survives broken JSON', () => {
    expect(loadSettings(withJson({ theme: 'dark', maxDays: 7 }))).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark', maxDays: 7 })
    expect(loadSettings(withJson('{oops'))).toEqual(DEFAULT_SETTINGS)
    expect(loadSettings(withJson('[1,2]'))).toEqual(DEFAULT_SETTINGS)
    expect(loadSettings(withJson('null'))).toEqual(DEFAULT_SETTINGS)
  })

  test('maxItems/maxDays: integers clamped into range, non-numbers fall back', () => {
    const s = loadSettings(withJson({ maxItems: 0, maxDays: -5 }))
    expect([s.maxItems, s.maxDays]).toEqual([100, 1])
    const f = loadSettings(withJson({ maxItems: 123.9, maxDays: 0.2 }))
    expect([f.maxItems, f.maxDays]).toEqual([123, 1])
    const bad = loadSettings(withJson({ maxItems: '5', maxDays: null }))
    expect([bad.maxItems, bad.maxDays]).toEqual([10000, 90])
    expect(loadSettings(withJson({ maxItems: 1e999 })).maxItems).toBe(10000) // Infinity は JSON で null になる
  })

  test('theme / hotkeyMode outside unions fall back; accelerator must be non-empty string', () => {
    const s = loadSettings(withJson({ theme: 'blue', hotkeyMode: 'x', accelerator: '  ' }))
    expect([s.theme, s.hotkeyMode, s.accelerator]).toEqual(['system', 'double-shift', 'Control+Alt+V'])
    expect(loadSettings(withJson({ accelerator: 5 })).accelerator).toBe('Control+Alt+V')
    expect(loadSettings(withJson({ accelerator: 'Alt+X', hotkeyMode: 'accelerator' }))).toMatchObject({
      accelerator: 'Alt+X', hotkeyMode: 'accelerator'
    })
  })

  test('non-boolean paused/autostart fall back', () => {
    const s = loadSettings(withJson({ paused: 'yes', autostart: 0 }))
    expect([s.paused, s.autostart]).toEqual([false, true])
  })

  test('windowBounds: finite numbers with width/height >= 1, otherwise null', () => {
    const b = { x: 10, y: 20, width: 800, height: 500 }
    expect(loadSettings(withJson({ windowBounds: b })).windowBounds).toEqual(b)
    expect(loadSettings(withJson({ windowBounds: { x: -50, y: -5, width: 1, height: 1 } })).windowBounds).toEqual({ x: -50, y: -5, width: 1, height: 1 })
    for (const bad of [
      { ...b, x: 'a' }, { x: 1, y: 2, width: 0, height: 5 }, { x: 1, y: 2, width: 5, height: 0 },
      { x: 1, y: 2, width: 5 }, { x: null, y: 2, width: 5, height: 5 }, [10, 20, 800, 500], 'x', 5, null
    ])
      expect(loadSettings(withJson({ windowBounds: bad })).windowBounds).toBeNull()
  })

  test('sidebarOpen / infoOpen default true; non-boolean falls back', () => {
    expect(loadSettings(withJson({ sidebarOpen: false, infoOpen: false }))).toMatchObject({ sidebarOpen: false, infoOpen: false })
    const s = loadSettings(withJson({ sidebarOpen: 'no', infoOpen: 0 }))
    expect([s.sidebarOpen, s.infoOpen]).toEqual([true, true])
  })

  test('saveSettings then loadSettings round-trips (creates parent dir)', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'settings-')), 'sub', 'settings.json')
    const s = { ...DEFAULT_SETTINGS, theme: 'light' as const, paused: true, maxItems: 500 }
    saveSettings(f, s)
    expect(loadSettings(f)).toEqual(s)
  })

  test('saveSettings overwrites atomically: no .tmp file is left behind and the old file is replaced whole', () => {
    const f = withJson({ theme: 'dark' })
    saveSettings(f, { ...DEFAULT_SETTINGS, theme: 'light' })
    expect(existsSync(`${f}.tmp`)).toBe(false)
    expect(JSON.parse(readFileSync(f, 'utf8')).theme).toBe('light')
  })

  test('trySaveSettings reports a failed write instead of throwing', () => {
    const blocker = tmp()
    writeFileSync(blocker, 'not a directory')
    const errors: unknown[] = []
    expect(trySaveSettings(join(blocker, 'settings.json'), DEFAULT_SETTINGS, (e) => errors.push(e))).toBe(false)
    expect(errors).toHaveLength(1)
  })

  test('trySaveSettings writes the file when it can', () => {
    const f = tmp()
    expect(trySaveSettings(f, { ...DEFAULT_SETTINGS, theme: 'dark' }, () => {})).toBe(true)
    expect(loadSettings(f).theme).toBe('dark')
  })

  test('new flags default to false and only accept booleans', () => {
    expect([DEFAULT_SETTINGS.gnomeShortcutOffered, DEFAULT_SETTINGS.hotkeyNoticeShown]).toEqual([false, false])
    expect(DEFAULT_SETTINGS.accelerator).toBe('Control+Alt+V')
    const on = loadSettings(withJson({ gnomeShortcutOffered: true, hotkeyNoticeShown: true }))
    expect([on.gnomeShortcutOffered, on.hotkeyNoticeShown]).toEqual([true, true])
    const bad = loadSettings(withJson({ gnomeShortcutOffered: 'yes', hotkeyNoticeShown: 1 }))
    expect([bad.gnomeShortcutOffered, bad.hotkeyNoticeShown]).toEqual([false, false])
  })

  test('clampLimit rounds to the range ends and falls back for non-numbers', () => {
    expect(clampLimit('maxItems', 5)).toBe(100)
    expect(clampLimit('maxItems', 999999)).toBe(100000)
    expect(clampLimit('maxDays', 99999)).toBe(3650)
    expect(clampLimit('maxDays', 0)).toBe(1)
    expect(clampLimit('maxItems', 250.7)).toBe(250)
    expect(clampLimit('maxItems', 'x')).toBe(10000)
    expect(clampLimit('maxDays', NaN)).toBe(90)
  })
})
