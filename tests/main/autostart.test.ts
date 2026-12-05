import { describe, test, expect } from 'vitest'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { desktopEntry, setLinuxAutostart } from '../../src/main/autostart'

describe('desktopEntry', () => {
  test('quotes the exec path and adds the x11 flag and --hidden', () => {
    const s = desktopEntry('/home/u/AppImages/konai clipper.appimage')
    expect(s).toContain('[Desktop Entry]')
    expect(s).toContain('Type=Application')
    expect(s).toContain('Name=konai-clipper')
    expect(s).toContain('Exec="/home/u/AppImages/konai clipper.appimage" --ozone-platform=x11 --hidden')
    expect(s).toContain('X-GNOME-Autostart-enabled=true')
  })
})

describe('setLinuxAutostart', () => {
  test('writes then removes the file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'autostart-'))
    const file = join(dir, 'sub', 'konai-clipper.desktop')
    setLinuxAutostart(true, file, '/opt/app')
    expect(readFileSync(file, 'utf8')).toContain('Exec="/opt/app" --ozone-platform=x11 --hidden')
    setLinuxAutostart(true, file, '/opt/moved') // rewritten every time
    expect(readFileSync(file, 'utf8')).toContain('Exec="/opt/moved" --ozone-platform=x11 --hidden')
    setLinuxAutostart(false, file, '/opt/app')
    expect(existsSync(file)).toBe(false)
    setLinuxAutostart(false, file, '/opt/app') // no throw when absent
  })
})
