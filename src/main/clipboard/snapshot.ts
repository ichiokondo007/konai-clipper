import { createHash } from 'node:crypto'
import type { NewItem } from '../items/repository'
import type { ImageStore } from '../images/store'
import { classifyText, titleFor } from './classify'
import type { ClipboardPort } from './port'

const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex')

const RTF_TYPES = ['text/rtf', 'raw:Rich Text Format']

/** True when a password manager asked for this content to be kept out of history. */
export async function isSecret(types: string[], port: ClipboardPort): Promise<boolean> {
  if (types.includes('raw:ExcludeClipboardContentFromMonitorProcessing')) return true
  if (types.includes('raw:CanIncludeInClipboardHistory')) {
    const bytes = await port.getBytes('raw:CanIncludeInClipboardHistory')
    if (bytes && bytes.length > 0 && bytes.every((b) => b === 0)) return true
  }
  for (const t of ['x-kde-passwordManagerHint', 'raw:x-kde-passwordManagerHint']) {
    if (types.includes(t) && (await port.getText(t))?.trim() === 'secret') return true
  }
  return false
}

async function firstText(port: ClipboardPort, types: string[], wanted: string[]): Promise<string | null> {
  for (const t of wanted) {
    if (!types.includes(t)) continue
    const s = await port.getText(t)
    if (s) return s
  }
  return null
}

/** Reads the current clipboard into a NewItem. Priority: files, image, text. null when empty. */
export async function readSnapshot(
  port: ClipboardPort,
  deps: { readFiles: (types: string[]) => Promise<string[]>; images: ImageStore; imageSignature: (png: Buffer) => string }
): Promise<NewItem | null> {
  const types = await port.types()
  const base = { text: null, html: null, rtf: null, lang: null, imagePath: null, thumbPath: null, width: null, height: null, filePaths: null }

  const files = await deps.readFiles(types)
  if (files.length > 0) {
    const contentHash = sha256('file:' + files.join('\n'))
    const thumbPath = files.length === 1 ? deps.images.thumbForFile(files[0], contentHash) : null
    return { ...base, kind: 'file', title: titleFor({ kind: 'file', filePaths: files }), filePaths: files, thumbPath, contentHash }
  }

  if (types.includes('image/png')) {
    const png = await port.getBytes('image/png')
    if (png && png.length > 0) {
      const contentHash = deps.imageSignature(png)
      const saved = deps.images.savePng(png, contentHash)
      return { ...base, ...saved, kind: 'image', title: titleFor({ kind: 'image', ...saved }), contentHash }
    }
  }

  const text = types.includes('text/plain') ? await port.getText('text/plain') : null
  if (text === null || text.trim() === '') return null
  return textItem(text, { html: await firstText(port, types, ['text/html']), rtf: await firstText(port, types, RTF_TYPES) })
}

/** Builds a text-family NewItem (kind/lang/title/contentHash derived from the text). */
export function textItem(text: string, extra: { html?: string | null; rtf?: string | null } = {}): NewItem {
  const { kind, lang } = classifyText(text)
  return {
    kind,
    lang,
    text,
    html: extra.html ?? null,
    rtf: extra.rtf ?? null,
    imagePath: null,
    thumbPath: null,
    width: null,
    height: null,
    filePaths: null,
    title: titleFor({ kind, text }),
    contentHash: sha256(`${kind}:${text}`)
  }
}
