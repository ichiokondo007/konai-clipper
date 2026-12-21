import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Settings } from '@shared/types'
import { TitleBar } from '../../src/renderer/components/TitleBar'

const settings: Settings = {
  theme: 'system', hotkeyMode: 'accelerator', accelerator: 'Control+Alt+V', maxItems: 10000, maxDays: 90, paused: false,
  autostart: true, windowBounds: null, sidebarOpen: true, infoOpen: true, gnomeShortcutOffered: false, hotkeyNoticeShown: true
}

let api: Record<string, any>
let changed: (s: Settings) => void

beforeEach(() => {
  api = {
    isPinned: vi.fn(async () => false),
    setPinned: vi.fn(async (on: boolean) => on),
    getSettings: vi.fn(async () => settings),
    onSettingsChanged: vi.fn((cb: (s: Settings) => void) => {
      changed = cb
      return () => {}
    }),
    updateSettings: vi.fn(async (p: Partial<Settings>) => ({ ...settings, ...p }))
  }
  vi.stubGlobal('clipper', api)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('pin button reflects isPinned and toggles via setPinned', async () => {
  render(<TitleBar onOpenSettings={vi.fn()} />)
  const btn = screen.getByRole('button', { name: '固定表示' })
  expect(btn.tabIndex).toBe(-1)
  await waitFor(() => expect(btn.getAttribute('aria-pressed')).toBe('false'))
  fireEvent.click(btn)
  expect(api.setPinned).toHaveBeenCalledWith(true)
  await waitFor(() => expect(btn.getAttribute('aria-pressed')).toBe('true'))
})

test('pin button starts pressed when already pinned', async () => {
  api.isPinned = vi.fn(async () => true)
  render(<TitleBar onOpenSettings={vi.fn()} />)
  await waitFor(() => expect(screen.getByRole('button', { name: '固定表示' }).getAttribute('aria-pressed')).toBe('true'))
})

test('U2 gear opens settings', () => {
  const onOpenSettings = vi.fn()
  render(<TitleBar onOpenSettings={onOpenSettings} />)
  const gear = screen.getByRole('button', { name: '設定' })
  expect(gear.getAttribute('title')).toBe('設定（Ctrl+,）')
  fireEvent.click(gear)
  expect(onOpenSettings).toHaveBeenCalledTimes(1)
})

test('U8 paused badge resumes', async () => {
  api.getSettings = vi.fn(async () => ({ ...settings, paused: true }))
  render(<TitleBar onOpenSettings={vi.fn()} />)
  const badge = await screen.findByRole('button', { name: /記録停止中/ })
  expect(badge.getAttribute('title')).toBe('押すと記録を再開します')
  expect(badge.textContent).toBe('⏸ 記録停止中')
  fireEvent.click(badge)
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ paused: false }))
  await waitFor(() => expect(screen.queryByText(/記録停止中/)).toBeNull())
})

test('U8 badge follows changes made elsewhere (tray)', async () => {
  render(<TitleBar onOpenSettings={vi.fn()} />)
  await waitFor(() => expect(api.getSettings).toHaveBeenCalled())
  expect(screen.queryByText(/記録停止中/)).toBeNull()
  changed({ ...settings, paused: true })
  await screen.findByText('⏸ 記録停止中')
})
