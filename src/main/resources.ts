import { app } from 'electron'
import { join } from 'node:path'

/** Path of a file in `resources/` (icons). Packaged: electron-builder extraResources puts them at <resources>/resources (outside the asar). */
export function resourcePath(name: string): string {
  const dir = app.isPackaged ? join(process.resourcesPath, 'resources') : join(app.getAppPath(), 'resources')
  return join(dir, name)
}
