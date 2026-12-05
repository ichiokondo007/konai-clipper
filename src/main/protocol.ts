import { isAbsolute, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { net, protocol } from 'electron'
import { parseFileUrl } from '@shared/fileUrl'

export interface FileAccessDeps {
  imagesDir: string
  thumbsDir: string
  /** DB に記録されたファイルパス（file 種別のアイテム）か */
  isKnownFilePath: (p: string) => boolean
}

const isInside = (dir: string, p: string): boolean => {
  const rel = relative(resolve(dir), p)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

/** images/thumbs 配下、または DB に記録されたパスだけ許可する。`..` は resolve で正規化してから判定。 */
export function isAllowedFilePath(p: string, deps: FileAccessDeps): boolean {
  if (!isAbsolute(p)) return false
  const norm = resolve(p)
  return isInside(deps.imagesDir, norm) || isInside(deps.thumbsDir, norm) || deps.isKnownFilePath(norm)
}

/** app ready より前に呼ぶ。 */
export function registerClipScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'clip-file', privileges: { standard: true, secure: true, supportFetchAPI: true } }
  ])
}

/** app ready 後に呼ぶ。 */
export function registerClipProtocol(deps: FileAccessDeps): void {
  protocol.handle('clip-file', async (request) => {
    const p = parseFileUrl(request.url)
    if (!p || !isAllowedFilePath(p, deps)) return new Response('forbidden', { status: 403 })
    try {
      return await net.fetch(pathToFileURL(resolve(p)).toString())
    } catch {
      return new Response('not found', { status: 404 }) // file deleted since it was recorded
    }
  })
}
