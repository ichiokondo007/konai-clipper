import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isSecret, readSnapshot, textItem } from '../../src/main/clipboard/snapshot'
import { ImageStore, type ImageOps } from '../../src/main/images/store'
import { fakePort, makePng } from '../helpers/fake-port'

const identityOps: ImageOps = { resizePng: (png) => png, thumbFromFile: () => null }

let dir: string
let images: ImageStore
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'snap-'))
  images = new ImageStore({ images: join(dir, 'images'), thumbs: join(dir, 'thumbs') }, identityOps)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const noFiles = async () => []
const fakeSig = (png: Buffer): string => 'sig:' + png.length

describe('readSnapshot', () => {
  test('files take priority over image and text', async () => {
    const port = fakePort({ 'text/uri-list': 'file:///tmp/a.txt', 'image/png': makePng(2, 2), 'text/plain': 'file:///tmp/a.txt' })
    const item = await readSnapshot(port, { readFiles: async () => ['/tmp/a.txt'], images, imageSignature: fakeSig })
    expect(item).toMatchObject({ kind: 'file', filePaths: ['/tmp/a.txt'], title: 'a.txt', thumbPath: null })
    expect(item!.contentHash).toMatch(/^[0-9a-f]{64}$/)
  })

  test('image is saved and item points at stored files', async () => {
    const png = makePng(10, 10)
    const item = await readSnapshot(fakePort({ 'image/png': png, 'text/plain': 'ignored' }), { readFiles: noFiles, images, imageSignature: fakeSig })
    expect(item).toMatchObject({ kind: 'image', width: 10, height: 10, title: '画像 10×10', text: null })
    expect(item!.imagePath!.startsWith(join(dir, 'images'))).toBe(true)
    expect(existsSync(item!.imagePath!)).toBe(true)
    expect(existsSync(item!.thumbPath!)).toBe(true)
  })

  test('same image yields the same content hash', async () => {
    const a = await readSnapshot(fakePort({ 'image/png': makePng(4, 4) }), { readFiles: noFiles, images, imageSignature: fakeSig })
    const b = await readSnapshot(fakePort({ 'image/png': makePng(4, 4) }), { readFiles: noFiles, images, imageSignature: fakeSig })
    expect(a!.contentHash).toBe(b!.contentHash)
  })

  test('text keeps html and rtf alongside plain text', async () => {
    const port = fakePort({ 'text/plain': 'Hello', 'text/html': '<b>Hello</b>', 'text/rtf': '{\\rtf1 Hello}' })
    expect(await readSnapshot(port, { readFiles: noFiles, images, imageSignature: fakeSig })).toMatchObject({
      kind: 'text', text: 'Hello', html: '<b>Hello</b>', rtf: '{\\rtf1 Hello}', title: 'Hello'
    })
  })

  test('rtf falls back to the Windows raw format', async () => {
    const port = fakePort({ 'text/plain': 'Hi', 'raw:Rich Text Format': '{\\rtf1 Hi}' })
    expect((await readSnapshot(port, { readFiles: noFiles, images, imageSignature: fakeSig }))!.rtf).toBe('{\\rtf1 Hi}')
  })

  test('textItem matches readSnapshot text items', async () => {
    for (const text of ['Hello', 'https://example.com/x', 'const a = 1;\nfunction f() { return a }']) {
      const snap = await readSnapshot(fakePort({ 'text/plain': text }), { readFiles: noFiles, images, imageSignature: fakeSig })
      expect(textItem(text)).toEqual(snap)
    }
  })

  test('text is classified', async () => {
    const item = await readSnapshot(fakePort({ 'text/plain': 'https://example.com/x' }), { readFiles: noFiles, images, imageSignature: fakeSig })
    expect(item).toMatchObject({ kind: 'url', contentHash: expect.any(String) })
  })

  test('whitespace-only or empty clipboard yields null', async () => {
    expect(await readSnapshot(fakePort({ 'text/plain': ' \n\t ' }), { readFiles: noFiles, images, imageSignature: fakeSig })).toBeNull()
    expect(await readSnapshot(fakePort({}), { readFiles: noFiles, images, imageSignature: fakeSig })).toBeNull()
  })
})

describe('isSecret', () => {
  test('ExcludeClipboardContentFromMonitorProcessing', async () => {
    expect(await isSecret(['text/plain', 'raw:ExcludeClipboardContentFromMonitorProcessing'], fakePort({}))).toBe(true)
  })
  test('KDE password manager hint', async () => {
    const port = fakePort({ 'x-kde-passwordManagerHint': 'secret' })
    expect(await isSecret(['x-kde-passwordManagerHint'], port)).toBe(true)
    expect(await isSecret(['x-kde-passwordManagerHint'], fakePort({ 'x-kde-passwordManagerHint': 'other' }))).toBe(false)
  })
  test('CanIncludeInClipboardHistory = 0', async () => {
    const zero = fakePort({ 'raw:CanIncludeInClipboardHistory': Buffer.alloc(4) })
    expect(await isSecret(['raw:CanIncludeInClipboardHistory'], zero)).toBe(true)
    const one = fakePort({ 'raw:CanIncludeInClipboardHistory': Buffer.from([1, 0, 0, 0]) })
    expect(await isSecret(['raw:CanIncludeInClipboardHistory'], one)).toBe(false)
  })
  test('ordinary clipboard is not secret', async () => {
    expect(await isSecret(['text/plain'], fakePort({ 'text/plain': 'x' }))).toBe(false)
  })
})
