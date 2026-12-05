import { nativeImage } from 'electron'
import type { ImageOps } from './store'

const scaled = (img: Electron.NativeImage, maxWidth: number): Buffer => {
  const { width } = img.getSize()
  return (width > maxWidth ? img.resize({ width: maxWidth }) : img).toPNG()
}

/** Production ImageOps backed by Electron's nativeImage. Not unit-tested (needs the Electron runtime). */
export const nativeImageOps: ImageOps = {
  resizePng: (png, maxWidth) => scaled(nativeImage.createFromBuffer(png), maxWidth),
  thumbFromFile: (path, maxWidth) => {
    const img = nativeImage.createFromPath(path)
    return img.isEmpty() ? null : scaled(img, maxWidth)
  }
}
