import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { app } from 'electron'

export const desktopEntry = (execPath: string): string =>
  ['[Desktop Entry]', 'Type=Application', 'Name=konai-clipper', `Exec="${execPath}" --ozone-platform=x11 --hidden`, 'X-GNOME-Autostart-enabled=true', ''].join('\n')

const defaultFile = (): string => join(homedir(), '.config', 'autostart', 'konai-clipper.desktop')

export function setLinuxAutostart(enabled: boolean, file: string, execPath: string): void {
  if (enabled) {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, desktopEntry(execPath), 'utf8')
  } else {
    rmSync(file, { force: true })
  }
}

/** Linux: writes/removes the .desktop file (rewritten on every start so a moved AppImage keeps working). Windows: login item. */
export function setAutostart(enabled: boolean): void {
  if (process.platform === 'linux') {
    setLinuxAutostart(enabled, defaultFile(), process.env.APPIMAGE ?? process.execPath)
  } else {
    app.setLoginItemSettings({ openAtLogin: enabled, args: ['--hidden'] })
  }
}
