/** 呼び出しキーを環境（native / GNOME / その他の Wayland）ごとにまとめて扱う。 */
import { DEFAULT_ACCELERATORS, fromGnome, gnomeConflictLabel } from '../../shared/shortcut'
import type { HotkeySetResult, HotkeyStatus, Settings } from '@shared/types'
import { OWN_PATH, type GnomeShortcuts } from './gnome'

export type HotkeyEnv = 'native' | 'gnome' | 'manual'

/** linux + wayland のとき、GNOME で gsettings が動けば 'gnome'、そうでなければ 'manual'。ほかは 'native' */
export function detectEnv(env: NodeJS.ProcessEnv, platform: string, gnomeAvailable: boolean): HotkeyEnv {
  if (platform !== 'linux' || env['XDG_SESSION_TYPE'] !== 'wayland') return 'native'
  const isGnome = /gnome/i.test(env['XDG_CURRENT_DESKTOP'] ?? '')
  return isGnome && gnomeAvailable ? 'gnome' : 'manual'
}

export interface HotkeyManagerDeps {
  getSettings: () => Settings
  updateSettings: (patch: Partial<Settings>) => void
  toggle: () => void
  gnome: GnomeShortcuts | null
  /** GNOME に登録する起動コマンド。開発実行では null（登録しない） */
  command: string | null
  register: (s: Settings, toggle: () => void) => { ok: boolean; dispose: () => void }
  env?: NodeJS.ProcessEnv
  platform?: string
}

export class HotkeyManager {
  private env: HotkeyEnv = 'native'
  private recording = false
  private nativeOk = true
  private disposeNative: (() => void) | null = null
  private gnomeAccel: string | null = null
  /** GNOME で見つけた（または登録した）項目の場所。利用者が手で作ったもの（custom0 など）のこともある */
  private gnomePath: string | null = null

  constructor(private readonly deps: HotkeyManagerDeps) {}

  async start(): Promise<void> {
    const env = this.deps.env ?? process.env
    const platform = this.deps.platform ?? process.platform
    const wayland = platform === 'linux' && env['XDG_SESSION_TYPE'] === 'wayland'
    const gnomeOk = wayland && this.deps.gnome ? await this.deps.gnome.available() : false
    this.env = detectEnv(env, platform, gnomeOk)
    if (this.env === 'native') this.registerNative(this.deps.getSettings())
    else if (this.env === 'gnome') await this.startGnome()
  }

  private async startGnome(): Promise<void> {
    const gnome = this.deps.gnome
    const { command } = this.deps
    if (!gnome) return
    const s = this.deps.getSettings()
    if (command !== null) {
      const res = await gnome.ensureOnStart({ command, offered: s.gnomeShortcutOffered })
      this.deps.updateSettings({
        gnomeShortcutOffered: res.offered,
        ...(res.accelerator ? { accelerator: res.accelerator } : {})
      })
      this.gnomeAccel = res.accelerator
      this.gnomePath = (await gnome.findOwn())?.path ?? null
    } else {
      // 開発実行: 登録はしない。あるものを読むだけ
      const own = await gnome.findOwn()
      this.gnomeAccel = own ? fromGnome(own.binding) : null
      this.gnomePath = own?.path ?? null
    }
  }

  private registerNative(s: Settings): boolean {
    this.disposeNative?.()
    this.disposeNative = null
    const r = this.deps.register(s, () => this.onToggle())
    this.disposeNative = r.dispose
    this.nativeOk = r.ok
    return r.ok
  }

  status(): HotkeyStatus {
    const s = this.deps.getSettings()
    const command = this.deps.command ?? ''
    if (this.env === 'native') {
      return {
        env: 'native',
        mode: s.hotkeyMode,
        accelerator: s.accelerator,
        ok: this.nativeOk,
        ...(this.nativeOk ? {} : { problem: 'taken' as const }),
        command
      }
    }
    if (this.env === 'gnome') {
      if (this.gnomeAccel === null) {
        return { env: 'gnome', mode: 'accelerator', accelerator: null, ok: false, problem: 'gnome-missing', command }
      }
      return {
        env: 'gnome',
        mode: 'accelerator',
        accelerator: this.gnomeAccel,
        ok: true,
        command
      }
    }
    return { env: 'manual', mode: 'accelerator', accelerator: null, ok: false, command }
  }

  async set(mode: 'double-shift' | 'accelerator', accelerator?: string): Promise<HotkeySetResult> {
    if (this.env === 'manual') return { ok: false, reason: 'unavailable' }
    if (this.env === 'gnome' && mode === 'double-shift') return { ok: false, reason: 'invalid' }
    if (mode === 'accelerator' && !accelerator) return { ok: false, reason: 'invalid' }
    if (this.env === 'gnome') return this.setGnome(accelerator as string)
    return this.setNative({ hotkeyMode: mode, ...(accelerator ? { accelerator } : {}) })
  }

  private async setGnome(accel: string): Promise<HotkeySetResult> {
    const { gnome, command } = this.deps
    if (!gnome || command === null) return { ok: false, reason: 'unavailable' }
    const path = this.gnomePath ?? OWN_PATH
    try {
      const other = await gnome.conflict(accel, path)
      if (other) {
        // 相手の名前は画面に出せるものだけ渡す（GNOME の内部名は渡さない）
        const label = gnomeConflictLabel(other)
        return { ok: false, reason: 'conflict', ...(label ? { with: label } : {}) }
      }
      await gnome.register(accel, command, path)
    } catch {
      return { ok: false, reason: 'unavailable' }
    }
    this.gnomePath = path
    this.gnomeAccel = accel
    this.deps.updateSettings({ hotkeyMode: 'accelerator', accelerator: accel, gnomeShortcutOffered: true })
    return { ok: true, status: this.status() }
  }

  private setNative(patch: Pick<Partial<Settings>, 'hotkeyMode' | 'accelerator'>): HotkeySetResult {
    const { hotkeyMode, accelerator } = this.deps.getSettings()
    this.deps.updateSettings(patch)
    if (this.registerNative(this.deps.getSettings())) return { ok: true, status: this.status() }
    // 断られた: 前の設定に戻して登録し直す
    this.deps.updateSettings({ hotkeyMode, accelerator })
    this.registerNative(this.deps.getSettings())
    return { ok: false, reason: 'taken' }
  }

  async reset(): Promise<HotkeySetResult> {
    if (this.env === 'manual') return { ok: false, reason: 'unavailable' }
    if (this.env === 'native') return this.setNative({ hotkeyMode: 'double-shift', accelerator: DEFAULT_ACCELERATORS[0] })
    const { gnome, command } = this.deps
    if (!gnome || command === null) return { ok: false, reason: 'unavailable' }
    const path = this.gnomePath ?? OWN_PATH
    const accel = await gnome.registerDefault(command, path)
    if (accel === null) return { ok: false, reason: 'conflict' }
    this.gnomeAccel = accel
    this.gnomePath = (await gnome.findOwn())?.path ?? path
    this.deps.updateSettings({ hotkeyMode: 'accelerator', accelerator: accel, gnomeShortcutOffered: true })
    return { ok: true, status: this.status() }
  }

  /** 設定画面でキーを記録している間は、呼び出しを無視する */
  setRecording(on: boolean): void {
    this.recording = on
  }

  /** `action` を渡すとホットキーとは別の切り替え（トレイ）を、同じ記録中の保護の下で動かす */
  onToggle(action: () => void = this.deps.toggle): void {
    if (this.recording) return
    action()
  }

  dispose(): void {
    this.disposeNative?.()
    this.disposeNative = null
  }
}
