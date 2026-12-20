import { expect, test } from 'vitest'
import { rotate, zoomIn, zoomOut } from '../../src/renderer/lib/zoom'

test('zoomIn/zoomOut walk the steps and clamp', () => {
  expect(zoomIn(1)).toBe(1.5); expect(zoomOut(1)).toBe(0.75)
  expect(zoomIn(4)).toBe(4); expect(zoomOut(0.25)).toBe(0.25)
  expect(zoomIn(0.6)).toBe(0.75); expect(zoomOut(0.6)).toBe(0.5)
})
test('zoom from outside the steps goes to the nearest step inward', () => {
  expect(zoomIn(0.1)).toBe(0.25); expect(zoomOut(0.1)).toBe(0.25)
  expect(zoomIn(9)).toBe(4); expect(zoomOut(9)).toBe(4)
})
test('rotate cycles by 90', () => { expect(rotate(270)).toBe(0); expect(rotate(0)).toBe(90) })
