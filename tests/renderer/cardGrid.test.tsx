import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { CardGrid } from '../../src/renderer/components/CardGrid'

beforeEach(() => {
  vi.stubGlobal('clipper', { fileUrl: (p: string) => p })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// Cards are overflow-hidden (rounded band), so their automatic minimum height is 0.
// With `auto` rows and a full scroll area, rows collapse to the band only.
test('grid rows are sized to the full card content', () => {
  const { container } = render(
    <CardGrid items={[]} selectedIndex={0} onSelect={() => {}} onDelete={() => {}} onCopy={() => {}} showPin={false} onTogglePin={() => {}} columns={4} onContextMenu={() => {}} />
  )
  const grid = container.firstElementChild as HTMLElement
  expect(grid.style.gridAutoRows).toBe('max-content')
})
