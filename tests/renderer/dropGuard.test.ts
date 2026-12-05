import { expect, test } from 'vitest'
import { installDropGuard } from '../../src/renderer/lib/dropGuard'

test('dragover and drop are default-prevented at document level, and can be removed', () => {
  const dispose = installDropGuard(document)
  for (const type of ['dragover', 'drop']) {
    const ev = new Event(type, { bubbles: true, cancelable: true })
    document.body.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
  }
  dispose()
  const ev = new Event('drop', { bubbles: true, cancelable: true })
  document.body.dispatchEvent(ev)
  expect(ev.defaultPrevented).toBe(false)
})
