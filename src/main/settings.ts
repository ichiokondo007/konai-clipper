import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Settings, WindowBounds } from '@shared/types'

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  hotkeyMode: 'double-shift',
  accelerator: 'Control+Alt+V',
  maxItems: 10000,
  maxDays: 90,
  paused: false,
  autostart: true,
  windowBounds: null,
  sidebarOpen: true,
  infoOpen: true,
  gnomeShortcutOffered: false,
  hotkeyNoticeShown: false
}

const THEMES = ['system', 'dark', 'light'] as const
const HOTKEY_MODES = ['double-shift', 'accelerator'] as const

export const LIMITS = { maxItems: [100, 100000], maxDays: [1, 3650] } as const

/** 数でなければ既定値。範囲の端に丸めて整数にする */
export function clampLimit(key: 'maxItems' | 'maxDays', v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULT_SETTINGS[key]
  const [min, max] = LIMITS[key]
  return Math.min(max, Math.max(min, Math.trunc(v)))
}

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function validBounds(v: unknown): WindowBounds | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const b = v as Record<string, unknown>
  if (!finite(b.x) || !finite(b.y) || !finite(b.width) || !finite(b.height)) return null
  if (b.width < 1 || b.height < 1) return null
  return { x: b.x, y: b.y, width: b.width, height: b.height }
}

/** 無い・壊れている・値が不正な場合は項目ごとに既定値で補う。 */
export function loadSettings(file: string): Settings {
  let raw: Record<string, unknown> = {}
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) raw = parsed as Record<string, unknown>
  } catch {
    /* 既定値を使う */
  }
  const d = DEFAULT_SETTINGS
  return {
    theme: oneOf(raw.theme, THEMES, d.theme),
    hotkeyMode: oneOf(raw.hotkeyMode, HOTKEY_MODES, d.hotkeyMode),
    accelerator: typeof raw.accelerator === 'string' && raw.accelerator.trim() !== '' ? raw.accelerator : d.accelerator,
    maxItems: clampLimit('maxItems', raw.maxItems),
    maxDays: clampLimit('maxDays', raw.maxDays),
    paused: typeof raw.paused === 'boolean' ? raw.paused : d.paused,
    autostart: typeof raw.autostart === 'boolean' ? raw.autostart : d.autostart,
    windowBounds: validBounds(raw.windowBounds),
    sidebarOpen: typeof raw.sidebarOpen === 'boolean' ? raw.sidebarOpen : d.sidebarOpen,
    infoOpen: typeof raw.infoOpen === 'boolean' ? raw.infoOpen : d.infoOpen,
    gnomeShortcutOffered: typeof raw.gnomeShortcutOffered === 'boolean' ? raw.gnomeShortcutOffered : d.gnomeShortcutOffered,
    hotkeyNoticeShown: typeof raw.hotkeyNoticeShown === 'boolean' ? raw.hotkeyNoticeShown : d.hotkeyNoticeShown
  }
}

export function saveSettings(file: string, s: Settings): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(s, null, 2), 'utf8') // 書き込み途中のクラッシュで settings.json を壊さない
  renameSync(tmp, file)
}

/** 書けなくても投げない（呼び出し側はメモリ上の値で動き続ける）。成功したら true */
export function trySaveSettings(file: string, s: Settings, onError: (err: unknown) => void): boolean {
  try {
    saveSettings(file, s)
    return true
  } catch (err) {
    onError(err)
    return false
  }
}
