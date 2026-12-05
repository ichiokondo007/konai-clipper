import { describe, test, expect, vi } from 'vitest'
import { resolve } from 'node:path'
import { fileUrl, parseFileUrl } from '../../src/shared/fileUrl'

vi.mock('electron', () => ({ net: {}, protocol: {} }))
const { isAllowedFilePath } = await import('../../src/main/protocol')

const imagesDir = resolve('/data/images')
const thumbsDir = resolve('/data/thumbs')
const deps = { imagesDir, thumbsDir }

describe('isAllowedFilePath', () => {
  test('allows files under images and thumbs', () => {
    expect(isAllowedFilePath(`${imagesDir}/a.png`, deps)).toBe(true)
    expect(isAllowedFilePath(`${thumbsDir}/sub/b.png`, deps)).toBe(true)
  })
  test('rejects anything outside images and thumbs, including paths a file item might record', () => {
    expect(isAllowedFilePath('/home/u/doc.txt', deps)).toBe(false)
    expect(isAllowedFilePath('/etc/passwd', deps)).toBe(false)
  })
  test('rejects path traversal and sibling-prefix dirs', () => {
    expect(isAllowedFilePath(`${imagesDir}/../secret`, deps)).toBe(false)
    expect(isAllowedFilePath(`${imagesDir}/../thumbs/../../etc/passwd`, deps)).toBe(false)
    expect(isAllowedFilePath(`${imagesDir}-evil/a.png`, deps)).toBe(false)
  })
  test('traversal that normalizes into an allowed dir is allowed; the dir itself and relative paths are not', () => {
    expect(isAllowedFilePath(`${imagesDir}/x/../a.png`, deps)).toBe(true)
    expect(isAllowedFilePath(imagesDir, deps)).toBe(false)
    expect(isAllowedFilePath('images/a.png', deps)).toBe(false)
  })
})

describe('fileUrl', () => {
  test.each(['/data/images/Ab C.png', 'C:\\Users\\U\\日本語 #1.png', '/a/b?c=d%20e'])('round-trips %s', (p) => {
    expect(parseFileUrl(fileUrl(p))).toBe(p)
  })
  test('rejects foreign urls', () => {
    expect(parseFileUrl('https://local/x')).toBeNull()
    expect(parseFileUrl('clip-file://other/x')).toBeNull()
    expect(parseFileUrl('clip-file://local/')).toBeNull()
    expect(parseFileUrl('nonsense')).toBeNull()
  })
})
