/** キー操作の変換（Electron の accelerator ⇔ GNOME の binding ⇔ 画面の表示）。副作用なし。 */

export interface KeyLike {
  key: string
  code: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
}

export type KeyResult =
  | { ok: true; accelerator: string }
  | { ok: false; reason: 'modifier-only' | 'need-modifier' | 'unsupported' }

export const DEFAULT_ACCELERATORS = ['Control+Alt+V', 'Super+Shift+V', 'Control+Alt+C'] as const

export const KEY_ERROR_TEXT: Record<'need-modifier' | 'unsupported', string> = {
  'need-modifier': 'Ctrl・Alt・Super のどれかと一緒に押してください',
  unsupported: 'このキーは使えません'
}

/** accelerator のキー名 → GNOME の keysym（英数字・F キーは別に扱う） */
const NAMED_KEYS: Record<string, string> = {
  Space: 'space',
  Tab: 'Tab',
  Backspace: 'BackSpace',
  Delete: 'Delete',
  Insert: 'Insert',
  Return: 'Return',
  Up: 'Up',
  Down: 'Down',
  Left: 'Left',
  Right: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'Page_Up',
  PageDown: 'Page_Down'
}

/** KeyboardEvent.code → accelerator のキー名（英数字・F キーは別に扱う） */
const CODE_KEYS: Record<string, string> = {
  Space: 'Space',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Enter: 'Return',
  NumpadEnter: 'Return',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown'
}

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'Super', 'OS', 'AltGraph'])
const GNOME_BY_KEYSYM = Object.fromEntries(Object.entries(NAMED_KEYS).map(([accel, sym]) => [sym.toLowerCase(), accel]))
const MOD_ORDER = ['Control', 'Alt', 'Shift', 'Super'] as const

function mainKeyFromCode(code: string): string | null {
  let m = /^Key([A-Z])$/.exec(code)
  if (m) return m[1]
  m = /^Digit([0-9])$/.exec(code)
  if (m) return m[1]
  m = /^(F(?:[1-9]|1[0-9]|2[0-4]))$/.exec(code)
  if (m) return m[1]
  return CODE_KEYS[code] ?? null
}

export function fromKeyEvent(e: KeyLike): KeyResult {
  if (MODIFIER_KEYS.has(e.key) || /^(Control|Alt|Shift|Meta|OS)(Left|Right)$/.test(e.code)) {
    return { ok: false, reason: 'modifier-only' }
  }
  const main = mainKeyFromCode(e.code)
  if (!main) return { ok: false, reason: 'unsupported' }
  const mods: string[] = []
  if (e.ctrlKey) mods.push('Control')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  if (e.metaKey) mods.push('Super')
  const isFunctionKey = /^F\d+$/.test(main)
  // Shift だけでは他のアプリの入力と区別がつかないので、F キー以外は Ctrl・Alt・Super のどれかを必須にする
  if (!isFunctionKey && !mods.some((m) => m !== 'Shift')) return { ok: false, reason: 'need-modifier' }
  return { ok: true, accelerator: [...mods, main].join('+') }
}

export function toGnome(accel: string): string {
  const parts = accel.split('+')
  const key = parts.pop() ?? ''
  const mods = parts.map((m) => `<${m === 'CommandOrControl' ? 'Control' : m}>`).join('')
  const sym = NAMED_KEYS[key] ?? (/^[A-Z]$/.test(key) ? key.toLowerCase() : key)
  return `${mods}${sym}`
}

export function fromGnome(binding: string): string | null {
  const m = /^((?:<[A-Za-z0-9_]+>)*)([^<>\s]+)$/.exec(binding.trim())
  if (!m) return null
  const mods = new Set<string>()
  for (const tag of m[1].match(/<([A-Za-z0-9_]+)>/g) ?? []) {
    const name = tag.slice(1, -1).toLowerCase()
    if (name === 'primary' || name === 'control' || name === 'ctrl') mods.add('Control')
    else if (name === 'alt' || name === 'mod1') mods.add('Alt')
    else if (name === 'shift') mods.add('Shift')
    else if (name === 'super' || name === 'mod4') mods.add('Super')
    else return null
  }
  const sym = m[2]
  let key: string | null = null
  if (/^[A-Za-z0-9]$/.test(sym)) key = sym.toUpperCase()
  else if (/^[Ff](?:[1-9]|1[0-9]|2[0-4])$/.test(sym)) key = sym.toUpperCase()
  else key = GNOME_BY_KEYSYM[sym.toLowerCase()] ?? null
  if (!key) return null
  return [...MOD_ORDER.filter((x) => mods.has(x)), key].join('+')
}

export function sameGnomeBinding(a: string, b: string): boolean {
  const na = fromGnome(a)
  const nb = fromGnome(b)
  if (na && nb) return na === nb
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

export function displayAccelerator(accel: string, platform: string): string {
  return accel
    .split('+')
    .map((p) => {
      if (p === 'Control' || p === 'CommandOrControl') return 'Ctrl'
      if (p === 'Super' && platform === 'win32') return 'Win'
      return p
    })
    .join(' + ')
}
