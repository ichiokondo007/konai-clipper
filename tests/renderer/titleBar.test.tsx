import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TitleBar } from '../../src/renderer/components/TitleBar'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('pin button reflects isPinned and toggles via setPinned', async () => {
  const setPinned = vi.fn(async (on: boolean) => on)
  vi.stubGlobal('clipper', { isPinned: vi.fn(async () => false), setPinned })
  render(<TitleBar />)
  const btn = screen.getByRole('button', { name: '固定表示' })
  expect(btn.tabIndex).toBe(-1)
  await waitFor(() => expect(btn.getAttribute('aria-pressed')).toBe('false'))
  fireEvent.click(btn)
  expect(setPinned).toHaveBeenCalledWith(true)
  await waitFor(() => expect(btn.getAttribute('aria-pressed')).toBe('true'))
})

test('pin button starts pressed when already pinned', async () => {
  vi.stubGlobal('clipper', { isPinned: vi.fn(async () => true), setPinned: vi.fn() })
  render(<TitleBar />)
  await waitFor(() => expect(screen.getByRole('button', { name: '固定表示' }).getAttribute('aria-pressed')).toBe('true'))
})
