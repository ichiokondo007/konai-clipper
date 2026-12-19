import { createHash } from 'node:crypto'
import { nativeImage } from 'electron'

const SIG_SIZE = 64

/** Pixel-based identity of a PNG: sha256 of the size and the RGBA bitmap downscaled to 64x64.
 *  Raw PNG bytes are not stable (X11 clipboard reads can return a re-encoded PNG of the same pixels),
 *  so image identity must not depend on them. Not unit-tested (needs the Electron runtime). */
export function imageSignature(png: Buffer): string {
  const img = nativeImage.createFromBuffer(png)
  const { width, height } = img.getSize()
  const small = img.resize({ width: SIG_SIZE, height: SIG_SIZE, quality: 'good' })
  return createHash('sha256').update(`${width}x${height}:`).update(small.toBitmap()).digest('hex')
}
