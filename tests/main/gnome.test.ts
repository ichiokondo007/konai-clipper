import { describe, test, expect } from 'vitest'
import { GnomeShortcuts, OWN_PATH, parseStrv, quoteCommand, type GsettingsRun } from '../../src/main/hotkey/gnome'

const MEDIA = 'org.gnome.settings-daemon.plugins.media-keys'
const CUSTOM = `${MEDIA}.custom-keybinding`
const P = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/'
const slot = (n: string): string => `${P}${n}/`

/** メモリ上の dconf を模した gsettings。値は gsettings が出力するとおりの GVariant 文字列で持つ */
function fakeGsettings(): { run: GsettingsRun; calls: string[][]; sets: string[][]; data: Map<string, string> } {
  const data = new Map<string, string>()
  const calls: string[][] = []
  const sets: string[][] = []
  const run: GsettingsRun = async (args) => {
    calls.push(args)
    const [cmd, schema, key, value] = args
    if (cmd === 'get') {
      const v = data.get(`${schema}\t${key}`)
      if (v !== undefined) return `${v}\n`
      if (schema === MEDIA && key === 'custom-keybindings') return '@as []\n'
      if (schema.startsWith(`${CUSTOM}:`)) return key === 'binding' || key === 'name' || key === 'command' ? "''\n" : ''
      throw new Error('No such key')
    }
    if (cmd === 'set') {
      sets.push(args)
      data.set(`${schema}\t${key}`, value)
      return ''
    }
    if (cmd === 'list-recursively') {
      const lines = [...data].filter(([k]) => k.startsWith(`${schema}\t`)).map(([k, v]) => `${schema} ${k.split('\t')[1]} ${v}`)
      if (!lines.length && schema.startsWith('org.gnome.mutter.wayland')) throw new Error('No such schema')
      return lines.join('\n') + (lines.length ? '\n' : '')
    }
    throw new Error('unknown command')
  }
  return { run, calls, sets, data }
}

/** 既存のカスタムショートカットを置く */
function putCustom(data: Map<string, string>, paths: string[], items: Record<string, { name?: string; command?: string; binding?: string }>): void {
  data.set(`${MEDIA}\tcustom-keybindings`, `[${paths.map((p) => `'${p}'`).join(', ')}]`)
  for (const [p, v] of Object.entries(items)) {
    data.set(`${CUSTOM}:${p}\tname`, `'${v.name ?? ''}'`)
    data.set(`${CUSTOM}:${p}\tcommand`, `'${v.command ?? ''}'`)
    data.set(`${CUSTOM}:${p}\tbinding`, `'${v.binding ?? ''}'`)
  }
}

const CMD = "'x' '--toggle'"
const own = (data: Map<string, string>, key: string): string | undefined => data.get(`${CUSTOM}:${OWN_PATH}\t${key}`)

describe('helpers', () => {
  test('parses strv', () => {
    expect(parseStrv('@as []')).toEqual([])
    expect(parseStrv("['/a/', '/b/']\n")).toEqual(['/a/', '/b/'])
    expect(parseStrv("['<Control><Alt>t', '<Super>t']")).toEqual(['<Control><Alt>t', '<Super>t'])
  })
  test('parses escaped quotes', () => {
    expect(parseStrv("['it\\'s']")).toEqual(["it's"])
    expect(parseStrv('["it\'s"]')).toEqual(["it's"])
  })
  test('quotes paths', () => {
    expect(quoteCommand(['/home/a b/x.AppImage', '--toggle'])).toBe("'/home/a b/x.AppImage' '--toggle'")
    expect(quoteCommand(["/home/o'k/x"])).toBe("'/home/o'\\''k/x'")
  })
})

describe('GnomeShortcuts', () => {
  test('registers default on first start', async () => {
    const f = fakeGsettings()
    const g = new GnomeShortcuts(f.run)
    expect(await g.ensureOnStart({ command: CMD, offered: false })).toEqual({ accelerator: 'Control+Alt+V', offered: true })
    expect(parseStrv(f.data.get(`${MEDIA}\tcustom-keybindings`)!)).toEqual([OWN_PATH])
    expect(own(f.data, 'binding')).toBe("'<Control><Alt>v'")
    expect(own(f.data, 'name')).toBe("'konai-clipper'")
    expect(own(f.data, 'command')).toBe("'\\'x\\' \\'--toggle\\''")
    // 書いた値を読み戻すと元のコマンドに戻る
    expect((await g.findOwn())?.command).toBe(CMD)
  })

  test('skips conflicting default', async () => {
    const f = fakeGsettings()
    f.data.set('org.gnome.desktop.wm.keybindings\tmaximize', "['<Control><Alt>v']")
    const g = new GnomeShortcuts(f.run)
    expect(await g.ensureOnStart({ command: CMD, offered: false })).toEqual({ accelerator: 'Shift+Super+V', offered: true })
    expect(own(f.data, 'binding')).toBe("'<Shift><Super>v'")
  })

  test('returns null when every default conflicts', async () => {
    const f = fakeGsettings()
    f.data.set('org.gnome.shell.keybindings\ta', "['<Control><Alt>v', '<Shift><Super>v']")
    f.data.set('org.gnome.mutter.keybindings\tb', "@as []")
    f.data.set(`${MEDIA}\tc`, "'<Primary><Alt>c'")
    const g = new GnomeShortcuts(f.run)
    expect(await g.registerDefault(CMD)).toBeNull()
    expect(f.sets).toEqual([])
  })

  test('adopts a manual binding', async () => {
    const f = fakeGsettings()
    putCustom(f.data, [slot('custom0')], {
      [slot('custom0')]: { name: 'Konai', command: '/home/u/AppImages/konaiclipper.appimage --toggle', binding: '<Super>c' }
    })
    const g = new GnomeShortcuts(f.run)
    const moved = quoteCommand(['/new place/konaiclipper.appimage', '--toggle'])
    // 採用したら offered にする: あとで GNOME 側で消されても作り直さない
    expect(await g.ensureOnStart({ command: moved, offered: false })).toEqual({ accelerator: 'Super+C', offered: true })
    expect(f.data.has(`${CUSTOM}:${OWN_PATH}\tbinding`)).toBe(false)
    expect(parseStrv(f.data.get(`${MEDIA}\tcustom-keybindings`)!)).toEqual([slot('custom0')])
    // 手動登録のコマンドは今の起動コマンドに直るが、キーは変わらない
    expect(f.data.get(`${CUSTOM}:${slot('custom0')}\tbinding`)).toBe("'<Super>c'")
    expect(await g.findOwn()).toEqual({ path: slot('custom0'), command: moved, binding: '<Super>c' })
  })

  test('updates stale command', async () => {
    const f = fakeGsettings()
    putCustom(f.data, [OWN_PATH], { [OWN_PATH]: { name: 'konai-clipper', command: "'/old/x.AppImage' '--toggle'", binding: '<Control><Alt>c' } })
    const g = new GnomeShortcuts(f.run)
    expect(await g.ensureOnStart({ command: CMD, offered: true })).toEqual({ accelerator: 'Control+Alt+C', offered: true })
    expect(f.sets.map((a) => a[2])).toEqual(['command'])
    expect(f.data.get(`${CUSTOM}:${OWN_PATH}\tbinding`)).toBe("'<Control><Alt>c'")
    expect((await g.findOwn())?.command).toBe(CMD)
  })

  test('leaves an up-to-date entry alone', async () => {
    const f = fakeGsettings()
    const g = new GnomeShortcuts(f.run)
    await g.register('Control+Alt+V', CMD)
    f.sets.length = 0
    expect(await g.ensureOnStart({ command: CMD, offered: true })).toEqual({ accelerator: 'Control+Alt+V', offered: true })
    expect(f.sets).toEqual([])
  })

  test('does not re-register after offered', async () => {
    const f = fakeGsettings()
    const g = new GnomeShortcuts(f.run)
    expect(await g.ensureOnStart({ command: CMD, offered: true })).toEqual({ accelerator: null, offered: true })
    expect(f.sets).toEqual([])
  })

  test('keeps other custom bindings', async () => {
    const f = fakeGsettings()
    putCustom(f.data, [slot('custom0'), slot('custom1')], {
      [slot('custom0')]: { name: 'term', command: 'kgx', binding: '<Super>t' },
      [slot('custom1')]: { name: 'ulancher', command: 'ulauncher-toggle', binding: '<Shift>space' }
    })
    const before = new Map(f.data)
    const g = new GnomeShortcuts(f.run)
    await g.ensureOnStart({ command: CMD, offered: false })
    expect(parseStrv(f.data.get(`${MEDIA}\tcustom-keybindings`)!)).toEqual([slot('custom0'), slot('custom1'), OWN_PATH])
    for (const [k, v] of before) if (!k.endsWith('\tcustom-keybindings')) expect(f.data.get(k)).toBe(v)
  })

  test('does not add the own path twice', async () => {
    const f = fakeGsettings()
    const g = new GnomeShortcuts(f.run)
    await g.register('Control+Alt+V', CMD)
    await g.register('Control+Alt+C', CMD)
    expect(parseStrv(f.data.get(`${MEDIA}\tcustom-keybindings`)!)).toEqual([OWN_PATH])
    expect(own(f.data, 'binding')).toBe("'<Control><Alt>c'")
  })

  test('reports conflict name', async () => {
    const f = fakeGsettings()
    putCustom(f.data, [slot('custom0'), slot('custom1')], {
      [slot('custom0')]: { name: 'term', command: 'kgx', binding: '<Super>t' },
      [slot('custom1')]: { name: 'ulancher', command: 'ulauncher-toggle', binding: '<Shift>space' }
    })
    const g = new GnomeShortcuts(f.run)
    expect(await g.conflict('Shift+Space')).toEqual({ kind: 'custom', name: 'ulancher' })
    expect(await g.conflict('Shift+Space', slot('custom1'))).toBeNull()
    expect(await g.conflict('Control+Alt+V')).toBeNull()
  })

  test('reports schema key as conflict name, ignoring order and Primary', async () => {
    const f = fakeGsettings()
    f.data.set('org.gnome.desktop.wm.keybindings\tswitch-windows', "['<Alt>Tab', '<Primary><Alt>q']")
    f.data.set(`${MEDIA}\tscreensaver`, "'<Super>l'")
    f.data.set(`${MEDIA}\tcustom-keybindings`, '@as []')
    const g = new GnomeShortcuts(f.run)
    expect(await g.conflict('Alt+Control+Q')).toEqual({ kind: 'gnome', name: 'switch-windows' })
    expect(await g.conflict('Super+L')).toEqual({ kind: 'gnome', name: 'screensaver' })
    expect(await g.conflict('Alt+Tab')).toEqual({ kind: 'gnome', name: 'switch-windows' })
  })

  test('survives gsettings failure', async () => {
    const g = new GnomeShortcuts(async () => { throw new Error('boom') })
    expect(await g.available()).toBe(false)
    expect(await g.findOwn()).toBeNull()
    expect(await g.conflict('Control+Alt+V')).toBeNull()
    expect(await g.registerDefault(CMD)).toBeNull()
    expect(await g.ensureOnStart({ command: CMD, offered: false })).toEqual({ accelerator: null, offered: false })
  })

  test('ensureOnStart still returns the found binding when fixing the command fails', async () => {
    const f = fakeGsettings()
    putCustom(f.data, [slot('custom0')], { [slot('custom0')]: { name: 'k', command: 'old --toggle konai-clipper', binding: '<Super>c' } })
    const run: GsettingsRun = async (args) => {
      if (args[0] === 'set') throw new Error('readonly')
      return f.run(args)
    }
    const g = new GnomeShortcuts(run)
    expect(await g.ensureOnStart({ command: CMD, offered: false })).toEqual({ accelerator: 'Super+C', offered: true })
  })

  test('a deleted adopted binding is not re-registered on the next start', async () => {
    const f = fakeGsettings()
    putCustom(f.data, [slot('custom0')], { [slot('custom0')]: { name: 'k', command: '/a/Konai-Clipper.AppImage --toggle', binding: '<Super>c' } })
    const g = new GnomeShortcuts(f.run)
    const first = await g.ensureOnStart({ command: CMD, offered: false })
    expect(first.offered).toBe(true)
    // 利用者が GNOME の設定から消した
    f.data.set(`${MEDIA}\tcustom-keybindings`, '@as []')
    f.sets.length = 0
    expect(await g.ensureOnStart({ command: CMD, offered: first.offered })).toEqual({ accelerator: null, offered: true })
    expect(f.sets).toEqual([])
  })

  test("never adopts nor modifies another konai app's --toggle shortcut", async () => {
    const f = fakeGsettings()
    const draw = { name: 'Konai Draw', command: '/home/u/AppImages/konaidraw.appimage --toggle', binding: '<Super>d' }
    putCustom(f.data, [slot('custom0')], { [slot('custom0')]: draw })
    const g = new GnomeShortcuts(f.run)
    expect(await g.findOwn()).toBeNull()
    expect(await g.ensureOnStart({ command: CMD, offered: false })).toEqual({ accelerator: 'Control+Alt+V', offered: true })
    expect(f.data.get(`${CUSTOM}:${slot('custom0')}\tcommand`)).toBe(`'${draw.command}'`)
    expect(f.data.get(`${CUSTOM}:${slot('custom0')}\tbinding`)).toBe("'<Super>d'")
    expect(f.data.get(`${CUSTOM}:${slot('custom0')}\tname`)).toBe("'Konai Draw'")
    expect(parseStrv(f.data.get(`${MEDIA}\tcustom-keybindings`)!)).toEqual([slot('custom0'), OWN_PATH])
  })

  test('adopts konai-clipper spellings', async () => {
    for (const cmd of ['/x/konai-clipper --toggle', '/x/Konai_Clipper.AppImage --toggle', '/x/konai clipper --toggle', '/x/KonaiClipper --toggle']) {
      const f = fakeGsettings()
      putCustom(f.data, [slot('custom0')], { [slot('custom0')]: { name: 'k', command: cmd, binding: '<Super>c' } })
      expect((await new GnomeShortcuts(f.run).findOwn())?.path).toBe(slot('custom0'))
    }
  })

  test('registerDefault with a path ignores that binding in conflicts and writes to it', async () => {
    const f = fakeGsettings()
    putCustom(f.data, [slot('custom0')], { [slot('custom0')]: { name: 'konai', command: "'x' --toggle", binding: '<Primary><Alt>v' } })
    const g = new GnomeShortcuts(f.run)
    expect(await g.registerDefault(CMD, slot('custom0'))).toBe('Control+Alt+V')
    expect(f.data.get(`${CUSTOM}:${slot('custom0')}\tcommand`)).toContain('--toggle')
    expect(f.data.get(`${MEDIA}\tcustom-keybindings`)).toBe(`['${slot('custom0')}']`)
  })
})
