import { existsSync, readFileSync } from 'node:fs'
import type { Item } from '@shared/types'
import { writeFilePaths, type PowerShellRunner } from './files'
import type { ClipboardPort } from './port'

export interface WriteDeps {
  port: ClipboardPort
  platform: NodeJS.Platform
  readFile?: (path: string) => Buffer
  exists?: (path: string) => boolean
  runPowerShell?: PowerShellRunner
}

/** Puts an item back on the clipboard. Files that no longer exist are skipped; nothing is written if none remain.
 *  Resolves true if something was written. */
export async function writeItem(item: Item, deps: WriteDeps): Promise<boolean> {
  const { port } = deps
  if (item.kind === 'image') {
    if (!item.imagePath || !(deps.exists ?? existsSync)(item.imagePath)) return false
    await port.write({ 'image/png': (deps.readFile ?? readFileSync)(item.imagePath) })
    return true
  }
  if (item.kind === 'file') {
    const exists = deps.exists ?? existsSync
    return writeFilePaths(port, (item.filePaths ?? []).filter((p) => exists(p)), deps.platform, { runPowerShell: deps.runPowerShell })
  }
  if (item.text === null) return false
  const entries: Record<string, string> = { 'text/plain': item.text }
  if (item.html) entries['text/html'] = item.html
  if (item.rtf) entries['text/rtf'] = item.rtf
  await port.write(entries)
  return true
}
