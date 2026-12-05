import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Settings } from '@shared/types'

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  hotkeyMode: 'double-shift',
  accelerator: 'CommandOrControl+Shift+V',
  maxItems: 10000,
  maxDays: 90,
  paused: false,
  autostart: true
}

const THEMES = ['system', 'dark', 'light'] as const
const HOTKEY_MODES = ['double-shift', 'accelerator'] as const

const positiveInt = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(1, Math.trunc(v)) : fallback

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback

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
    maxItems: positiveInt(raw.maxItems, d.maxItems),
    maxDays: positiveInt(raw.maxDays, d.maxDays),
    paused: typeof raw.paused === 'boolean' ? raw.paused : d.paused,
    autostart: typeof raw.autostart === 'boolean' ? raw.autostart : d.autostart
  }
}

export function saveSettings(file: string, s: Settings): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(s, null, 2), 'utf8') // 書き込み途中のクラッシュで settings.json を壊さない
  renameSync(tmp, file)
}
