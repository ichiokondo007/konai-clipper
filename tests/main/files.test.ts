import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, truncateSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  parseUriList, parseGnomeCopiedFiles, parsePowerShellPaths, buildSetClipboardScript, readFilePaths, writeFilePaths
} from '../../src/main/clipboard/files'
import { ImageStore, pngSize, type ImageOps } from '../../src/main/images/store'
import { fromElectronType, toElectronType } from '../../src/main/clipboard/port'
import { fakePort, makePng } from '../helpers/fake-port'

describe('parseUriList', () => {
  test('decodes percent-encoding and ignores comments', () => {
    expect(parseUriList('# comment\r\nfile:///home/u/%E8%AD%B0%E4%BA%8B.txt\r\n')).toEqual(['/home/u/議事.txt'])
  })
  test('ignores non-file URLs and blank lines', () => {
    expect(parseUriList('https://example.com\n\nfile:///a%20b\n')).toEqual(['/a b'])
  })
})

describe('parseGnomeCopiedFiles', () => {
  test('skips the copy/cut header line', () => {
    expect(parseGnomeCopiedFiles('copy\nfile:///a\nfile:///b%20c')).toEqual(['/a', '/b c'])
    expect(parseGnomeCopiedFiles('cut\nfile:///a')).toEqual(['/a'])
  })
})

describe('readFilePaths (Linux)', () => {
  test('uses text/uri-list', async () => {
    const port = fakePort({ 'text/uri-list': 'file:///tmp/a.txt\r\nfile:///tmp/b.txt\r\n' })
    expect(await readFilePaths(port, 'linux')).toEqual(['/tmp/a.txt', '/tmp/b.txt'])
  })
  test('falls back to x-special/gnome-copied-files', async () => {
    const port = fakePort({ 'raw:x-special/gnome-copied-files': 'copy\nfile:///tmp/a.txt' })
    expect(await readFilePaths(port, 'linux')).toEqual(['/tmp/a.txt'])
  })
  test('no file types gives empty list', async () => {
    expect(await readFilePaths(fakePort({ 'text/plain': 'x' }), 'linux')).toEqual([])
  })
})

describe('readFilePaths (Windows)', () => {
  test('runs PowerShell only when a file format is present', async () => {
    const scripts: string[] = []
    const run = async (s: string) => (scripts.push(s), 'C:\\a.txt\r\nC:\\b c.txt\r\n')
    expect(await readFilePaths(fakePort({ 'text/plain': 'x' }), 'win32', { runPowerShell: run })).toEqual([])
    expect(scripts).toHaveLength(0)
    const port = fakePort({ 'raw:FileNameW': Buffer.from('x') })
    expect(await readFilePaths(port, 'win32', { runPowerShell: run })).toEqual(['C:\\a.txt', 'C:\\b c.txt'])
    expect(scripts[0]).toContain('Get-Clipboard -Format FileDropList')
  })
  test('parsePowerShellPaths drops blank lines', () => {
    expect(parsePowerShellPaths('C:\\a\r\n\r\n C:\\b \r\n')).toEqual(['C:\\a', 'C:\\b'])
  })
})

describe('writeFilePaths', () => {
  test('Linux writes uri-list and gnome-copied-files in one write', async () => {
    const port = fakePort({})
    await writeFilePaths(port, ['/tmp/a b.txt', '/tmp/議事.txt'], 'linux')
    expect(port.writes).toEqual([
      {
        'text/uri-list': 'file:///tmp/a%20b.txt\r\nfile:///tmp/%E8%AD%B0%E4%BA%8B.txt\r\n',
        'raw:x-special/gnome-copied-files': 'copy\nfile:///tmp/a%20b.txt\nfile:///tmp/%E8%AD%B0%E4%BA%8B.txt'
      }
    ])
  })
  test('Windows uses Set-Clipboard with quoted literal paths', async () => {
    const scripts: string[] = []
    const port = fakePort({})
    await writeFilePaths(port, ['C:\\it\'s.txt', 'C:\\b.txt'], 'win32', { runPowerShell: async (s) => (scripts.push(s), '') })
    expect(scripts).toEqual(["Set-Clipboard -LiteralPath 'C:\\it''s.txt','C:\\b.txt'"])
    expect(port.writes).toHaveLength(0)
    expect(buildSetClipboardScript(['C:\\x'])).toBe("Set-Clipboard -LiteralPath 'C:\\x'")
  })
})

describe('port type name mapping', () => {
  test('raw OS formats round-trip', () => {
    const e = 'electron application/osclipboard;format="Rich Text Format"'
    expect(fromElectronType(e)).toBe('raw:Rich Text Format')
    expect(toElectronType('raw:Rich Text Format')).toBe(e)
  })
  test('plain MIME types pass through, internal ones are dropped', () => {
    expect(fromElectronType('image/png')).toBe('image/png')
    expect(toElectronType('image/png')).toBe('image/png')
    expect(fromElectronType('electron application/osclipboard;format="TARGETS"')).toBeNull()
    expect(fromElectronType('electron application/bookmark')).toBeNull()
  })
})

describe('ImageStore', () => {
  let dir: string
  const calls: string[] = []
  const ops: ImageOps = {
    resizePng: (png, w) => (calls.push(`resize:${w}`), png),
    thumbFromFile: (p, w) => (calls.push(`file:${p}:${w}`), Buffer.from('thumb'))
  }
  let store: ImageStore
  beforeEach(() => {
    calls.length = 0
    dir = mkdtempSync(join(tmpdir(), 'store-'))
    store = new ImageStore({ images: join(dir, 'images'), thumbs: join(dir, 'thumbs') }, ops)
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  test('pngSize reads IHDR', () => {
    expect(pngSize(makePng(7, 3))).toEqual({ width: 7, height: 3 })
    expect(() => pngSize(Buffer.from('nope'))).toThrow()
  })

  test('savePng writes both files with a 400px thumbnail request', () => {
    const r = store.savePng(makePng(1000, 500), 'abc')
    expect(r).toMatchObject({ width: 1000, height: 500, imagePath: join(dir, 'images', 'abc.png'), thumbPath: join(dir, 'thumbs', 'abc.png') })
    expect(existsSync(r.imagePath) && existsSync(r.thumbPath)).toBe(true)
    expect(calls).toEqual(['resize:400'])
  })

  test('thumbForFile makes a thumbnail for an image file', () => {
    const f = join(dir, 'a.PNG')
    writeFileSync(f, 'x')
    expect(store.thumbForFile(f, 'h1')).toBe(join(dir, 'thumbs', 'h1.png'))
  })

  test('thumbForFile skips files over 20MB and non-images', () => {
    const big = join(dir, 'big.png')
    writeFileSync(big, '')
    truncateSync(big, 20 * 1024 * 1024 + 1)
    const txt = join(dir, 'a.txt')
    writeFileSync(txt, 'x')
    expect(store.thumbForFile(big, 'h')).toBeNull()
    expect(store.thumbForFile(txt, 'h')).toBeNull()
    expect(store.thumbForFile(join(dir, 'missing.png'), 'h')).toBeNull()
    expect(calls).toEqual([])
  })

  test('remove deletes files and tolerates missing ones', () => {
    const r = store.savePng(makePng(2, 2), 'x')
    store.remove([r.imagePath, r.thumbPath, join(dir, 'gone.png')])
    expect(existsSync(r.imagePath) || existsSync(r.thumbPath)).toBe(false)
  })
})
