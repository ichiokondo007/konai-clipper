import { expect, test } from 'vitest'
import { relativeTime } from '../../src/renderer/lib/time'
import { columnsFor } from '../../src/renderer/components/CardGrid'

const now = new Date(2026, 11, 6, 12, 0, 0).getTime()

test('relativeTime formats', () => {
  expect(relativeTime(now - 30_000, now)).toBe('たった今')
  expect(relativeTime(now - 5 * 60_000, now)).toBe('5分前')
  expect(relativeTime(now - 3 * 3600_000, now)).toBe('3時間前')
  expect(relativeTime(now - 2 * 86400_000, now)).toBe('2日前')
  expect(relativeTime(now - 10 * 86400_000, now)).toBe('11月26日')
})

test('columnsFor', () => {
  expect(columnsFor(999)).toBe(3)
  expect(columnsFor(1000)).toBe(4)
})
