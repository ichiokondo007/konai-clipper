/** GNOME のカスタムショートカットを gsettings で登録・確認する。gsettings が使えない環境では何もしない。 */
import { execFile } from 'node:child_process'
import { DEFAULT_ACCELERATORS, fromGnome, sameGnomeBinding, toGnome, type GnomeConflict } from '../../shared/shortcut'

/** gsettings を呼ぶ関数。stdout を返し、失敗は reject する（テストでは差し替える） */
export type GsettingsRun = (args: string[]) => Promise<string>

export const OWN_PATH = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/konai-clipper/'
const OWN_NAME = 'konai-clipper'

const MEDIA_KEYS = 'org.gnome.settings-daemon.plugins.media-keys'
const CUSTOM_SCHEMA = `${MEDIA_KEYS}.custom-keybinding`
const LIST_KEY = 'custom-keybindings'
/** 重なりを調べるスキーマ。存在しないものは飛ばす */
const CONFLICT_SCHEMAS = [
  'org.gnome.desktop.wm.keybindings',
  'org.gnome.shell.keybindings',
  'org.gnome.mutter.keybindings',
  'org.gnome.mutter.wayland.keybindings',
  MEDIA_KEYS
]

export const execGsettings: GsettingsRun = (args) =>
  new Promise((resolve, reject) => {
    execFile('gsettings', args, { timeout: 5000 }, (err, stdout) => (err ? reject(err) : resolve(stdout)))
  })

/** GVariant の文字列（'a' と "a"、\ のエスケープ付き）をすべて読む。`['a', 'b']` も `@as []` も扱える */
export function parseStrv(s: string): string[] {
  const out: string[] = []
  const re = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g
  for (let m = re.exec(s); m; m = re.exec(s)) out.push((m[1] ?? m[2]).replace(/\\(.)/g, '$1'))
  return out
}

/** コマンドの各部分を単一引用符で囲んで空白区切りにする。中の ' は '\'' にする */
export function quoteCommand(parts: string[]): string {
  return parts.map((p) => `'${p.replace(/'/g, `'\\''`)}'`).join(' ')
}

/** gsettings set に渡す GVariant の文字列 */
const gvString = (v: string): string => `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
const gvStrv = (v: string[]): string => `[${v.map(gvString).join(', ')}]`

interface Own { path: string; binding: string; command: string }

export class GnomeShortcuts {
  constructor(private readonly run: GsettingsRun) {}

  private itemSchema(path: string): string {
    return `${CUSTOM_SCHEMA}:${path}`
  }

  private async getStr(path: string, key: string): Promise<string> {
    return parseStrv(await this.run(['get', this.itemSchema(path), key]))[0] ?? ''
  }

  private async list(): Promise<string[]> {
    return parseStrv(await this.run(['get', MEDIA_KEYS, LIST_KEY]))
  }

  async available(): Promise<boolean> {
    try {
      await this.list()
      return true
    } catch {
      return false
    }
  }

  async findOwn(): Promise<Own | null> {
    try {
      const paths = await this.list()
      let manual: Own | null = null
      for (const path of paths) {
        const command = await this.getStr(path, 'command')
        const isOwn = path === OWN_PATH
        // 手動登録の見分け方。konai-draw など、ほかの konai-* アプリの --toggle は採用しない
        const looksOwn = /--toggle/.test(command) && /konai[-_ ]?clipper/i.test(command)
        if (!isOwn && !looksOwn) continue
        const found = { path, command, binding: await this.getStr(path, 'binding') }
        if (isOwn) return found
        manual ??= found
      }
      return manual
    } catch {
      return null
    }
  }

  /** accel と重なる相手（GNOME 本体のキー名か、カスタムの name）。無ければ null。調べられないものは飛ばす */
  async conflict(accel: string, exceptPath?: string): Promise<GnomeConflict | null> {
    const target = toGnome(accel)
    for (const schema of CONFLICT_SCHEMAS) {
      let out: string
      try {
        out = await this.run(['list-recursively', schema])
      } catch {
        continue
      }
      for (const line of out.split('\n')) {
        const m = /^(\S+) (\S+) (.*)$/.exec(line)
        if (!m || m[1] !== schema) continue
        if (parseStrv(m[3]).some((b) => b.includes('<') && sameGnomeBinding(b, target))) return { kind: 'gnome', name: m[2] }
      }
    }
    try {
      for (const path of await this.list()) {
        if (path === exceptPath) continue
        const binding = await this.getStr(path, 'binding')
        if (binding && sameGnomeBinding(binding, target)) return { kind: 'custom', name: await this.getStr(path, 'name') }
      }
    } catch {
      /* 一覧が読めなければ重なりは見つからない */
    }
    return null
  }

  /** 項目を書いて、一覧に無ければ足す。失敗したら reject する（呼び出し側が知らせる） */
  async register(accel: string, command: string, path: string = OWN_PATH): Promise<void> {
    const schema = this.itemSchema(path)
    await this.run(['set', schema, 'name', gvString(OWN_NAME)])
    await this.run(['set', schema, 'command', gvString(command)])
    await this.run(['set', schema, 'binding', gvString(toGnome(accel))])
    const paths = await this.list()
    if (!paths.includes(path)) await this.run(['set', MEDIA_KEYS, LIST_KEY, gvStrv([...paths, path])])
  }

  async setCommand(path: string, command: string): Promise<void> {
    await this.run(['set', this.itemSchema(path), 'command', gvString(command)])
  }

  async ensureOnStart(opts: { command: string; offered: boolean }): Promise<{ accelerator: string | null; offered: boolean }> {
    const { command, offered } = opts
    try {
      if (!(await this.available())) return { accelerator: null, offered }
      const own = await this.findOwn()
      if (own) {
        if (own.command !== command) {
          try {
            await this.setCommand(own.path, command)
          } catch {
            /* コマンドを直せなくても、見つかったキーは返す */
          }
        }
        // 見つかった（手動登録を採用した）ら、あとで GNOME 側で消されても作り直さない
        return { accelerator: fromGnome(own.binding), offered: true }
      }
      if (offered) return { accelerator: null, offered }
      return { accelerator: await this.registerDefault(command), offered: true }
    } catch {
      return { accelerator: null, offered }
    }
  }

  /** 空いている既定キーを登録してその accelerator を返す。全部重なる・失敗したときは null。path の項目は重なりの検査から除く */
  async registerDefault(command: string, path: string = OWN_PATH): Promise<string | null> {
    try {
      for (const accel of DEFAULT_ACCELERATORS) {
        if (await this.conflict(accel, path)) continue
        await this.register(accel, command, path)
        return accel
      }
    } catch {
      /* gsettings の失敗は登録なしとして扱う */
    }
    return null
  }
}
