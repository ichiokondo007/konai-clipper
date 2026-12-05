import { describe, test, expect } from 'vitest'
import { ToggleGuard } from '../../src/main/toggleGuard'

describe('ToggleGuard', () => {
  test('ignores a toggle within 200ms of a blur-hide only', () => {
    let t = 1000
    const g = new ToggleGuard(() => t)
    expect(g.shouldIgnore()).toBe(false)
    g.markBlurHide()
    t += 100
    expect(g.shouldIgnore()).toBe(true)
    t += 150
    expect(g.shouldIgnore()).toBe(false)
  })
})
