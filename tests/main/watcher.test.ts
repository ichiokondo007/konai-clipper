import { describe, expect, test, vi } from 'vitest'
import { openDb } from '../../src/main/db/connection'
import { ItemRepository, type NewItem } from '../../src/main/items/repository'
import { ClipboardWatcher } from '../../src/main/clipboard/watcher'
import { writeItem } from '../../src/main/clipboard/writer'
import { fakePort, makePng } from '../helpers/fake-port'
import type { ClipboardPort } from '../../src/main/clipboard/port'
import type { Item } from '@shared/types'

const blank = { html: null, rtf: null, lang: null, imagePath: null, thumbPath: null, width: null, height: null, filePaths: null }
const readStub = async (port: ClipboardPort): Promise<NewItem | null> => {
  const types = await port.types()
  if (types.includes('image/png')) {
    const png = (await port.getBytes('image/png'))!
    return { ...blank, kind: 'image', title: 'img', text: null, contentHash: 'img:' + png.length + png[png.length - 20] }
  }
  const text = await port.getText('text/plain')
  return text === null ? null : { ...blank, kind: 'text', title: text, text, contentHash: 'text:' + text }
}

const fakeSig = (b: Buffer): string => 'sig:' + b.length + ':' + b[b.length - 20]

function setup(data: Record<string, string | Buffer>, over: Partial<ConstructorParameters<typeof ClipboardWatcher>[0]> = {}) {
  const port = fakePort(data)
  const repo = new ItemRepository(openDb(':memory:'), (() => { let n = 1000; return () => n++ })())
  const onChange = vi.fn()
  const clock = { t: 0 }
  const state = { paused: false }
  const watcher = new ClipboardWatcher({
    port, repo, read: readStub, imageSignature: fakeSig, onChange, isPaused: () => state.paused, now: () => clock.t, log: () => {}, ...over
  })
  const set = (d: Record<string, string | Buffer>) => {
    for (const k of Object.keys(data)) delete data[k]
    Object.assign(data, d)
  }
  const all = () => repo.search({ text: '', tab: 'history', limit: 50 })
  return { port, repo, onChange, clock, state, watcher, set, all }
}

describe('ClipboardWatcher', () => {
  test('first tick only records baseline', async () => {
    const s = setup({ 'text/plain': 'hello' })
    await s.watcher.tick()
    expect(s.all()).toHaveLength(0)
    expect(s.onChange).not.toHaveBeenCalled()
  })

  test('new text is recorded once and onChange fires', async () => {
    const s = setup({ 'text/plain': 'a' })
    await s.watcher.tick()
    s.set({ 'text/plain': 'b' })
    await s.watcher.tick()
    await s.watcher.tick()
    expect(s.all().map((i) => i.text)).toEqual(['b'])
    expect(s.onChange).toHaveBeenCalledTimes(1)
  })

  test('same content copied again bumps instead of inserting', async () => {
    const s = setup({ 'text/plain': 'a' })
    await s.watcher.tick()
    s.set({ 'text/plain': 'b' }); await s.watcher.tick()
    s.set({ 'text/plain': 'c' }); await s.watcher.tick()
    s.set({ 'text/plain': 'b' }); await s.watcher.tick()
    const items = s.all()
    expect(items.map((i) => i.text)).toEqual(['b', 'c'])
    expect(items).toHaveLength(2)
    expect(s.onChange).toHaveBeenCalledTimes(3)
  })

  test('change right after expectSelfWrite is not recorded', async () => {
    const s = setup({ 'text/plain': 'a' })
    await s.watcher.tick()
    s.watcher.expectSelfWrite()
    s.set({ 'text/plain': 'mine' }); await s.watcher.tick()
    s.set({ 'text/plain': 'other' }); await s.watcher.tick()
    expect(s.all().map((i) => i.text)).toEqual(['other'])
  })

  test('paused and secret contents are not recorded', async () => {
    const s = setup({ 'text/plain': 'a' })
    await s.watcher.tick()
    s.state.paused = true
    s.set({ 'text/plain': 'while paused' }); await s.watcher.tick()
    s.state.paused = false
    s.set({ 'text/plain': 'pw', 'raw:ExcludeClipboardContentFromMonitorProcessing': '1' }); await s.watcher.tick()
    expect(s.all()).toHaveLength(0)
    s.set({ 'text/plain': 'ok' }); await s.watcher.tick()
    expect(s.all().map((i) => i.text)).toEqual(['ok'])
  })

  test('same image held for many ticks fetches image bytes at most once per imageRecheckMs', async () => {
    const s = setup({ 'image/png': makePng(4, 4) })
    await s.watcher.tick() // baseline
    s.port.calls.length = 0
    for (let i = 0; i < 10; i++) {
      s.clock.t += 100
      await s.watcher.tick()
    }
    expect(s.port.calls.filter((c) => c === 'getBytes:image/png').length).toBeLessThanOrEqual(1)
    expect(s.all()).toHaveLength(0)
  })

  test('a different image with identical types is recorded after imageRecheckMs', async () => {
    const s = setup({ 'image/png': makePng(4, 4) })
    await s.watcher.tick()
    s.set({ 'image/png': makePng(5, 5) })
    s.clock.t += 100
    await s.watcher.tick()
    expect(s.all()).toHaveLength(0)
    s.clock.t += 1500
    await s.watcher.tick()
    expect(s.all()).toHaveLength(1)
    expect(s.onChange).toHaveBeenCalledTimes(1)
  })

  test('re-encoded bytes of the same pixels are not recorded again', async () => {
    const same = (): string => 'same-pixels'
    const s = setup({ 'image/png': makePng(4, 4) }, { imageSignature: same })
    await s.watcher.tick() // baseline
    s.set({ 'image/png': makePng(9, 9) }) // different bytes (and size), same signature
    s.clock.t += 1500
    await s.watcher.tick()
    s.set({ 'image/png': makePng(7, 7) })
    s.clock.t += 1500
    await s.watcher.tick()
    expect(s.all()).toHaveLength(0)
    expect(s.onChange).not.toHaveBeenCalled()
  })

  test('a different signature with identical types is recorded', async () => {
    const s = setup({ 'image/png': makePng(4, 4) }, { imageSignature: (b) => b.toString('hex') })
    await s.watcher.tick()
    s.set({ 'image/png': makePng(5, 5) }) // different bytes, different pixels
    s.clock.t += 1500
    await s.watcher.tick()
    expect(s.all()).toHaveLength(1)
    expect(s.onChange).toHaveBeenCalledTimes(1)
  })

  test('image held for 10 rechecks with identical bytes is decoded once', async () => {
    const sig = vi.fn(fakeSig)
    const s = setup({ 'image/png': makePng(4, 4) }, { imageSignature: sig })
    await s.watcher.tick() // baseline
    for (let i = 0; i < 10; i++) {
      s.clock.t += 1500
      await s.watcher.tick()
    }
    expect(sig).toHaveBeenCalledTimes(1)
    expect(s.all()).toHaveLength(0)
  })

  test('re-encoded bytes with the same signature: one decode per distinct bytes, no new row', async () => {
    const sig = vi.fn(() => 'same-pixels')
    const s = setup({ 'image/png': makePng(4, 4) }, { imageSignature: sig })
    await s.watcher.tick()
    for (const n of [5, 6, 6, 6, 7, 7]) {
      s.set({ 'image/png': makePng(n, n) })
      s.clock.t += 1500
      await s.watcher.tick()
    }
    expect(sig).toHaveBeenCalledTimes(4) // 4x4, 5x5, 6x6, 7x7
    expect(s.all()).toHaveLength(0)
  })

  test('a new image is decoded once in total even though read() also needs its signature', async () => {
    const sig = vi.fn(fakeSig)
    const seen: string[] = []
    const s = setup({ 'image/png': makePng(4, 4) }, {
      imageSignature: sig,
      read: async (p, memo) => {
        const png = (await p.getBytes('image/png'))!
        seen.push(memo(png))
        return readStub(p)
      }
    })
    await s.watcher.tick()
    s.set({ 'image/png': makePng(5, 5) })
    s.clock.t += 1500
    await s.watcher.tick()
    expect(s.all()).toHaveLength(1)
    expect(sig).toHaveBeenCalledTimes(2) // baseline + new image; read() reused the cache
    expect(seen).toHaveLength(1)
  })

  test('an undecodable image is logged once and not retried every tick', async () => {
    const log = vi.fn()
    const sig = vi.fn((_b: Buffer): string => { throw new Error('bad image') })
    const s = setup({ 'text/plain': 'a' }, { imageSignature: sig, log })
    await s.watcher.tick()
    s.set({ 'text/plain': 'a', 'image/png': makePng(4, 4) })
    for (let i = 0; i < 10; i++) {
      s.clock.t += 400
      await s.watcher.tick()
    }
    expect(sig).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledTimes(1)
    expect(s.all()).toHaveLength(0)
    s.set({ 'text/plain': 'next' })
    await s.watcher.tick()
    expect(s.all().map((i) => i.text)).toEqual(['next'])
  })

  test('a slow image fetch stretches the re-fetch gap (20x the fetch time)', async () => {
    const data: Record<string, string | Buffer> = { 'image/png': makePng(4, 4) }
    const inner = fakePort(data)
    const clock = { t: 0 }
    const port = { ...inner, getBytes: async (t: string) => { clock.t += 500; return inner.getBytes(t) } }
    const s = setup({}, { port, now: () => clock.t })
    await s.watcher.tick() // baseline fetch takes 500ms -> next gap 10000ms
    inner.calls.length = 0
    for (let i = 0; i < 10; i++) {
      clock.t += 400
      await s.watcher.tick()
    }
    expect(inner.calls.filter((c) => c === 'getBytes:image/png')).toHaveLength(0) // 4000ms < 10000ms
    clock.t += 6000
    await s.watcher.tick()
    expect(inner.calls.filter((c) => c === 'getBytes:image/png')).toHaveLength(1)
  })

  test('a failing read is logged, records nothing, and polling continues', async () => {
    const log = vi.fn()
    let fail = true
    const s = setup({ 'text/plain': 'a' }, {
      log,
      read: async (p) => {
        if (fail) throw new Error('not a PNG')
        return readStub(p)
      }
    })
    await s.watcher.tick()
    s.set({ 'text/plain': 'b' })
    await expect(s.watcher.tick()).resolves.toBeUndefined()
    await expect(s.watcher.tick()).resolves.toBeUndefined() // second failure for the same copy: logged
    expect(log).toHaveBeenCalledTimes(1)
    expect(s.all()).toHaveLength(0)
    fail = false
    s.set({ 'text/plain': 'c' }); await s.watcher.tick()
    expect(s.all().map((i) => i.text)).toEqual(['c'])
  })

  test('transient failure then success records the item', async () => {
    const log = vi.fn()
    let fail = true
    const s = setup({ 'text/plain': 'a' }, { log, read: async (p) => { if (fail) throw new Error('boom'); return readStub(p) } })
    await s.watcher.tick()
    s.set({ 'text/plain': 'b' })
    await s.watcher.tick() // fails, not committed
    fail = false
    await s.watcher.tick() // retried
    expect(s.all().map((i) => i.text)).toEqual(['b'])
    expect(log).not.toHaveBeenCalled()
  })

  test('two consecutive failures for the same copy log once and stop retrying', async () => {
    const log = vi.fn()
    const s = setup({ 'text/plain': 'a' }, { log, read: async () => { throw new Error('boom') } })
    await s.watcher.tick()
    s.set({ 'text/plain': 'b' })
    for (let i = 0; i < 4; i++) await s.watcher.tick()
    expect(log).toHaveBeenCalledTimes(1)
    expect(s.all()).toHaveLength(0)
  })

  test('self-write of unchanged content, then a real copy is still recorded', async () => {
    const s = setup({ 'text/plain': 'a' })
    await s.watcher.tick()
    s.watcher.expectSelfWrite('text:a') // item A picked while A is already on the clipboard
    await s.watcher.tick()
    s.clock.t += 500
    s.set({ 'text/plain': 'b' }); await s.watcher.tick()
    expect(s.all().map((i) => i.text)).toEqual(['b'])
  })

  test('self-write with hash skips only the matching content', async () => {
    const s = setup({ 'text/plain': 'a' })
    await s.watcher.tick()
    s.watcher.expectSelfWrite('text:mine')
    s.set({ 'text/plain': 'mine' }); await s.watcher.tick()
    expect(s.all()).toHaveLength(0)
  })

  test('self-write expectation expires', async () => {
    const s = setup({ 'text/plain': 'a' })
    await s.watcher.tick()
    s.watcher.expectSelfWrite()
    s.clock.t += 2500
    s.set({ 'text/plain': 'b' }); await s.watcher.tick()
    expect(s.all().map((i) => i.text)).toEqual(['b'])
  })

  test('uses one frozen read per tick when the port supports freeze', async () => {
    const inner = fakePort({ 'text/plain': 'a' })
    const freeze = vi.fn(async () => inner)
    const s = setup({}, { port: { ...inner, freeze } })
    await s.watcher.tick()
    expect(freeze).toHaveBeenCalledTimes(1)
  })
})

describe('writeItem', () => {
  const base: Item = {
    id: 1, kind: 'text', category: 'text', title: 't', text: null, html: null, rtf: null, lang: null, imagePath: null, thumbPath: null,
    width: null, height: null, filePaths: null, filesMissing: false, contentHash: 'h', createdAt: 0, lastUsedAt: 0,
    isSnippet: false, isPinned: false, folderId: null
  }

  test('text with html and rtf writes all three', async () => {
    const port = fakePort({})
    await expect(writeItem({ ...base, text: 'x', html: '<b>x</b>', rtf: '{\\rtf1 x}' }, { port, platform: 'linux' })).resolves.toBe(true)
    expect(port.writes).toEqual([{ 'text/plain': 'x', 'text/html': '<b>x</b>', 'text/rtf': '{\\rtf1 x}' }])
  })

  test('plain text writes only text/plain', async () => {
    const port = fakePort({})
    await writeItem({ ...base, text: 'x' }, { port, platform: 'linux' })
    expect(port.writes).toEqual([{ 'text/plain': 'x' }])
  })

  test('text item without text writes nothing and returns false', async () => {
    const port = fakePort({})
    await expect(writeItem({ ...base, text: null }, { port, platform: 'linux' })).resolves.toBe(false)
    expect(port.writes).toEqual([])
  })

  test('image reads imagePath and writes image/png', async () => {
    const port = fakePort({})
    const png = makePng(2, 2)
    const readFile = vi.fn(() => png)
    await writeItem({ ...base, kind: 'image', imagePath: '/img/a.png' }, { port, platform: 'linux', readFile, exists: () => true })
    expect(readFile).toHaveBeenCalledWith('/img/a.png')
    expect(port.writes).toEqual([{ 'image/png': png }])
  })

  test('image with a missing imagePath writes nothing', async () => {
    const port = fakePort({})
    await expect(
      writeItem({ ...base, kind: 'image', imagePath: '/img/gone.png' }, { port, platform: 'linux', exists: () => false })
    ).resolves.toBe(false)
    expect(port.writes).toEqual([])
  })

  test('files write only the paths that exist', async () => {
    const port = fakePort({})
    await writeItem({ ...base, kind: 'file', filePaths: ['/a/ok.txt', '/a/gone.txt'], filesMissing: true }, {
      port, platform: 'linux', exists: (p) => p === '/a/ok.txt'
    })
    expect(port.writes).toHaveLength(1)
    expect(port.writes[0]['text/uri-list']).toBe('file:///a/ok.txt\r\n')
    expect(port.writes[0]['raw:x-special/gnome-copied-files']).toBe('copy\nfile:///a/ok.txt')
  })

  test('all files missing writes nothing', async () => {
    const port = fakePort({})
    await expect(
      writeItem({ ...base, kind: 'file', filePaths: ['/a/gone.txt'] }, { port, platform: 'linux', exists: () => false })
    ).resolves.toBe(false)
    expect(port.writes).toEqual([])
  })
})
