import { expect, test, vi } from 'vitest'
import { createLaunchQueue } from '../../src/main/secondInstance'

test('launches before attach are queued and replayed in order; later ones go straight through', () => {
  const q = createLaunchQueue<string>()
  q.push('a')
  q.push('b')
  const h = vi.fn()
  q.attach(h)
  expect(h.mock.calls).toEqual([['a'], ['b']])
  q.push('c')
  expect(h.mock.calls).toEqual([['a'], ['b'], ['c']])
})
