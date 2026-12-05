import { execFile } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { ClipboardPort } from './port'

const URI_LIST = 'text/uri-list'
// Custom MIME types are only written correctly through the raw form (verified on X11/XWayland).
const GNOME_FILES = 'raw:x-special/gnome-copied-files'
const WINDOWS_FILE_FORMATS = ['raw:FileNameW', 'raw:FileName', 'raw:FileGroupDescriptorW']

export type PowerShellRunner = (script: string) => Promise<string>

export const runPowerShell: PowerShellRunner = (script) =>
  new Promise((resolve, reject) => {
    execFile(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${script}`],
      { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 5000 },
      (err, stdout) => (err ? reject(err) : resolve(stdout))
    )
  })

const toPath = (url: string): string | null => {
  try {
    return fileURLToPath(url)
  } catch {
    return null
  }
}

export function parseUriList(s: string): string[] {
  return s
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#') && l.startsWith('file://'))
    .map(toPath)
    .filter((p): p is string => p !== null)
}

/** `x-special/gnome-copied-files`: first line is `copy` or `cut`, then one URL per line. */
export function parseGnomeCopiedFiles(s: string): string[] {
  const lines = s.split(/\r?\n/)
  return parseUriList(lines.slice(/^(copy|cut)$/.test(lines[0]?.trim() ?? '') ? 1 : 0).join('\n'))
}

export const READ_FILE_DROP_SCRIPT = 'Get-Clipboard -Format FileDropList | ForEach-Object { $_.FullName }'

export function parsePowerShellPaths(out: string): string[] {
  return out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '')
}

export async function readFilePaths(
  port: ClipboardPort,
  platform: NodeJS.Platform,
  opts: { types?: string[]; runPowerShell?: PowerShellRunner } = {}
): Promise<string[]> {
  const types = opts.types ?? (await port.types())
  if (platform === 'win32') {
    if (!WINDOWS_FILE_FORMATS.some((f) => types.includes(f))) return []
    return parsePowerShellPaths(await (opts.runPowerShell ?? runPowerShell)(READ_FILE_DROP_SCRIPT))
  }
  if (types.includes(URI_LIST)) {
    const paths = parseUriList((await port.getText(URI_LIST)) ?? '')
    if (paths.length > 0) return paths
  }
  if (types.includes(GNOME_FILES)) return parseGnomeCopiedFiles((await port.getText(GNOME_FILES)) ?? '')
  return []
}

const psQuote = (s: string): string => `'${s.replace(/'/g, "''")}'`

export function buildSetClipboardScript(paths: string[]): string {
  return `Set-Clipboard -LiteralPath ${paths.map(psQuote).join(',')}`
}

export async function writeFilePaths(
  port: ClipboardPort,
  paths: string[],
  platform: NodeJS.Platform,
  opts: { runPowerShell?: PowerShellRunner } = {}
): Promise<boolean> {
  if (paths.length === 0) return false
  if (platform === 'win32') {
    await (opts.runPowerShell ?? runPowerShell)(buildSetClipboardScript(paths))
    return true
  }
  const urls = paths.map((p) => pathToFileURL(p).href)
  await port.write({
    [URI_LIST]: urls.join('\r\n') + '\r\n',
    [GNOME_FILES]: 'copy\n' + urls.join('\n')
  })
  return true
}
