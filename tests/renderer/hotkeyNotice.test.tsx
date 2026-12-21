import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { HotkeyStatus, Settings } from '@shared/types'
import App from '../../src/renderer/App'
import { hotkeyNoticeText, useHotkeyNotice, type HotkeyNotice } from '../../src/renderer/hooks/useHotkeyNotice'

const settings = { hotkeyNoticeShown: false, sidebarOpen: true, infoOpen: true } as Settings
const gnome: HotkeyStatus = { env: 'gnome', mode: 'accelerator', accelerator: 'Control+Alt+V', ok: true, command: 'x' }

let api: Record<string, any>
let shown: (() => void) | undefined

beforeEach(() => {
  shown = undefined
  api = {
    getSettings: vi.fn(async () => settings),
    hotkeyStatus: vi.fn(async () => gnome),
    updateSettings: vi.fn(async (p: Partial<Settings>) => ({ ...settings, ...p })),
    onShown: vi.fn((cb: () => void) => {
      shown = cb
      return () => {}
    })
  }
  vi.stubGlobal('clipper', api)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('notice text per status', () => {
  expect(hotkeyNoticeText(gnome, 'linux')).toEqual({ message: '呼び出しキーは Ctrl + Alt + V です', actionLabel: '設定で変更' })
  expect(hotkeyNoticeText({ ...gnome, env: 'native', accelerator: 'Super+Shift+V' }, 'win32')).toEqual({
    message: '呼び出しキーは Win + Shift + V です',
    actionLabel: '設定で変更'
  })
  expect(hotkeyNoticeText({ env: 'native', mode: 'double-shift', accelerator: null, ok: true, command: 'x' }, 'win32')).toEqual({
    message: '呼び出しキーは Shift 2 回です',
    actionLabel: '設定で変更'
  })
  const missing = { message: '呼び出しキーが未登録です', actionLabel: '設定を開く' }
  expect(hotkeyNoticeText({ ...gnome, accelerator: null, ok: false, problem: 'gnome-missing' }, 'linux')).toEqual(missing)
  expect(hotkeyNoticeText({ env: 'manual', mode: 'accelerator', accelerator: null, ok: true, command: 'x' }, 'linux')).toEqual(missing)
  expect(hotkeyNoticeText({ ...gnome, env: 'native', ok: false, problem: 'taken' }, 'linux')).toEqual(missing)
})

test('U1 first-run notice once', async () => {
  const show = vi.fn<(n: HotkeyNotice) => void>()
  const { rerender } = renderHook(() => useHotkeyNotice(show, 'linux'))
  await waitFor(() => expect(show).toHaveBeenCalledWith({ message: '呼び出しキーは Ctrl + Alt + V です', actionLabel: '設定で変更' }))
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ hotkeyNoticeShown: true }))
  rerender()
  await act(async () => {})
  expect(show).toHaveBeenCalledTimes(1)
  expect(api.updateSettings).toHaveBeenCalledTimes(1)
})

test('U1 no notice once shown', async () => {
  api.getSettings = vi.fn(async () => ({ ...settings, hotkeyNoticeShown: true }))
  const show = vi.fn()
  renderHook(() => useHotkeyNotice(show, 'linux'))
  await waitFor(() => expect(api.getSettings).toHaveBeenCalled())
  await act(async () => {})
  expect(show).not.toHaveBeenCalled()
  expect(api.hotkeyStatus).not.toHaveBeenCalled()
  expect(api.updateSettings).not.toHaveBeenCalled()
})

test('U1 a hidden start waits until the window is shown', async () => {
  const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  const show = vi.fn()
  renderHook(() => useHotkeyNotice(show, 'linux'))
  await act(async () => {})
  expect(api.getSettings).not.toHaveBeenCalled()
  expect(show).not.toHaveBeenCalled()
  vis.mockReturnValue('visible')
  act(() => shown!())
  await waitFor(() => expect(show).toHaveBeenCalledTimes(1))
  act(() => shown!())
  await act(async () => {})
  expect(show).toHaveBeenCalledTimes(1)
  vis.mockRestore()
})

test('a failed status read shows nothing and keeps the flag', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  api.hotkeyStatus = vi.fn(async () => {
    throw new Error('x')
  })
  const show = vi.fn()
  renderHook(() => useHotkeyNotice(show, 'linux'))
  await waitFor(() => expect(err).toHaveBeenCalled())
  expect(show).not.toHaveBeenCalled()
  expect(api.updateSettings).not.toHaveBeenCalled()
  err.mockRestore()
})

/** App を描くのに要る残りの窓口（お知らせとは関係しない） */
function appApi(): Record<string, unknown> {
  return {
    search: vi.fn(async () => []),
    onItemsChanged: vi.fn(() => () => {}),
    onThemeChanged: vi.fn(() => () => {}),
    onSettingsChanged: vi.fn(() => () => {}),
    onOpenSettings: vi.fn(() => () => {}),
    isPinned: vi.fn(async () => false),
    countByCategory: vi.fn(async () => ({ all: 0, text: 0, cli: 0, url: 0, notion: 0, file: 0, folder: 0, image: 0, other: 0 })),
    listFolders: vi.fn(async () => []),
    folderCounts: vi.fn(async () => ({ byFolder: {}, none: 0 })),
    setRecording: vi.fn(async () => {}),
    historyCount: vi.fn(async () => 0),
    clearPreview: vi.fn(async () => ({ count: 0, samples: [] }))
  }
}

test('U1 U2 the app shows the notice for 8 seconds and its button opens settings', async () => {
  Object.assign(api, appApi())
  render(<App />)
  await screen.findByText('呼び出しキーは Ctrl + Alt + V です')
  fireEvent.click(screen.getByRole('button', { name: '設定で変更' }))
  await screen.findByRole('dialog', { name: '設定' })
  expect(screen.queryByText('呼び出しキーは Ctrl + Alt + V です')).toBeNull()
})

test('the notice expires after 8 seconds', async () => {
  vi.useFakeTimers()
  Object.assign(api, appApi())
  render(<App />)
  // 返事（Promise）を確定させる。時間は進めない
  for (let i = 0; i < 5; i++) await act(async () => {})
  expect(screen.getByText('呼び出しキーは Ctrl + Alt + V です')).toBeTruthy()
  act(() => {
    vi.advanceTimersByTime(7900)
  })
  expect(screen.getByText('呼び出しキーは Ctrl + Alt + V です')).toBeTruthy()
  act(() => {
    vi.advanceTimersByTime(200)
  })
  expect(screen.queryByText('呼び出しキーは Ctrl + Alt + V です')).toBeNull()
})

test('the settings panel closes when the window is shown again; the tray 「設定…」 still ends open', async () => {
  let openSettings: (() => void) | undefined
  Object.assign(api, appApi(), {
    onOpenSettings: vi.fn((cb: () => void) => {
      openSettings = cb
      return () => {}
    })
  })
  render(<App />)
  await screen.findByText('呼び出しキーは Ctrl + Alt + V です')
  act(() => openSettings!())
  await screen.findByRole('dialog', { name: '設定' })
  // 隠れたあと呼び出しキーで出し直した: 一覧に戻って検索欄にフォーカス
  act(() => shown!())
  expect(screen.queryByRole('dialog', { name: '設定' })).toBeNull()
  expect(document.activeElement).toBe(screen.getByLabelText('検索'))
  // トレイの「設定…」: 本体は表示の通知のあとに settings:open を送る（別々に届いても、まとめて届いても開く）
  act(() => shown!())
  act(() => openSettings!())
  await screen.findByRole('dialog', { name: '設定' })
  act(() => {
    shown!()
    openSettings!()
  })
  expect(screen.getByRole('dialog', { name: '設定' })).toBeTruthy()
})
