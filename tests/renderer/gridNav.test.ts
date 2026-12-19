import { expect, test } from 'vitest'
import { moveSelection } from '../../src/renderer/lib/gridNav'

test('moveSelection', () => {
  expect(moveSelection(0, 'left', 4, 10)).toBe(0)
  expect(moveSelection(3, 'right', 4, 10)).toBe(4)
  expect(moveSelection(9, 'right', 4, 10)).toBe(9)
  expect(moveSelection(1, 'down', 4, 10)).toBe(5)
  expect(moveSelection(7, 'down', 4, 10)).toBe(7)
  expect(moveSelection(5, 'up', 4, 10)).toBe(1)
  expect(moveSelection(2, 'up', 4, 10)).toBe(2)
  expect(moveSelection(0, 'right', 4, 0)).toBe(0)
})
