import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'

export const THUMB_MAX_WIDTH = 400
export const THUMB_SOURCE_MAX_BYTES = 20 * 1024 * 1024
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'])

/** Image decoding/resizing, injected so tests don't need Electron's nativeImage. */
export interface ImageOps {
  /** PNG scaled down to at most maxWidth px wide (unchanged if already narrower) */
  resizePng(png: Buffer, maxWidth: number): Buffer
  /** PNG thumbnail of an image file, or null if it cannot be decoded */
  thumbFromFile(path: string, maxWidth: number): Buffer | null
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Width and height from the IHDR chunk (bytes 16-23, big-endian). */
export function pngSize(png: Buffer): { width: number; height: number } {
  if (png.length < 24 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('not a PNG')
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}

export class ImageStore {
  constructor(private readonly dir: { images: string; thumbs: string }, private readonly ops: ImageOps) {
    mkdirSync(dir.images, { recursive: true })
    mkdirSync(dir.thumbs, { recursive: true })
  }

  savePng(png: Buffer, hash: string): { imagePath: string; thumbPath: string; width: number; height: number } {
    const { width, height } = pngSize(png)
    const imagePath = join(this.dir.images, `${hash}.png`)
    const thumbPath = join(this.dir.thumbs, `${hash}.png`)
    writeFileSync(imagePath, png)
    writeFileSync(thumbPath, this.ops.resizePng(png, THUMB_MAX_WIDTH))
    return { imagePath, thumbPath, width, height }
  }

  /** Thumbnail for an image file on disk; null for non-images, files over 20MB, or undecodable files. */
  thumbForFile(path: string, hash: string): string | null {
    if (!IMAGE_EXTS.has(extname(path).toLowerCase())) return null
    try {
      if (statSync(path).size > THUMB_SOURCE_MAX_BYTES) return null
      const png = this.ops.thumbFromFile(path, THUMB_MAX_WIDTH)
      if (!png) return null
      const thumbPath = join(this.dir.thumbs, `${hash}.png`)
      writeFileSync(thumbPath, png)
      return thumbPath
    } catch {
      return null
    }
  }

  remove(paths: string[]): void {
    for (const p of paths) rmSync(p, { force: true })
  }
}
