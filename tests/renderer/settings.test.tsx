import { afterEach, beforeEach, expect, test, vi, type Mock } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { HotkeyStatus, Settings } from '@shared/types'
import { SettingsPanel } from '../../src/renderer/components/SettingsPanel'

const settings: Settings = {
  theme: 'system', hotkeyMode: 'accelerator', accelerator: 'Control+Alt+V', maxItems: 10000, maxDays: 90, paused: false,
  autostart: true, windowBounds: null, sidebarOpen: true, infoOpen: true, gnomeShortcutOffered: false, hotkeyNoticeShown: false
}
const accelStatus: HotkeyStatus = { env: 'native', mode: 'accelerator', accelerator: 'Control+Alt+V', ok: true, command: 'konai --toggle' }

let api: Record<string, any>
let onClose: Mock<() => void>

function setup(status: HotkeyStatus = accelStatus): void {
  api.hotkeyStatus = vi.fn(async () => status)
  render(<SettingsPanel onClose={onClose} onUndoable={vi.fn()} platform="linux" />)
}

beforeEach(() => {
  onClose = vi.fn<() => void>()
  api = {
    getSettings: vi.fn(async () => settings),
    onSettingsChanged: vi.fn(() => () => {}),
    hotkeyStatus: vi.fn(async () => accelStatus),
    setHotkey: vi.fn(async () => ({ ok: true, status: { ...accelStatus, accelerator: 'Control+Alt+K' } })),
    resetHotkey: vi.fn(async () => ({ ok: true, status: accelStatus })),
    setRecording: vi.fn(async () => {}),
    updateSettings: vi.fn(async () => settings)
  }
  vi.stubGlobal('clipper', api)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const press = (init: KeyboardEventInit): void => {
  fireEvent.keyDown(document.body, init)
}

test('opens as a labelled dialog with focus on the back button', async () => {
  setup()
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  expect(screen.getByRole('dialog', { name: '設定' })).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '← 戻る' }))
  expect(screen.getByRole('heading', { level: 2, name: '呼び出しキー' })).toBeTruthy()
})

test('U3 records a new key in two steps', async () => {
  setup()
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  fireEvent.click(screen.getByRole('button', { name: '変更' }))
  await screen.findByText('キーを押してください（Esc で取消）')
  press({ key: 'k', code: 'KeyK', ctrlKey: true, altKey: true })
  await screen.findByText('✓ Ctrl + Alt + K で呼び出せます')
  expect(api.setHotkey).toHaveBeenCalledWith('accelerator', 'Control+Alt+K')
  expect(api.setRecording).toHaveBeenLastCalledWith(false)
})

test('U3 shows reason and keeps old key', async () => {
  api.setHotkey = vi.fn(async () => ({ ok: false, reason: 'conflict', with: 'ulancher' }))
  setup()
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  fireEvent.click(screen.getByRole('button', { name: '変更' }))
  press({ key: 'k', code: 'KeyK', ctrlKey: true, altKey: true })
  await screen.findByText('GNOME の『ulancher』と同じキーです。別のキーを選んでください')
  expect(screen.getByText('✓ Ctrl + Alt + V で呼び出せます')).toBeTruthy()
})

test('need-modifier message keeps recording', async () => {
  setup()
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  fireEvent.click(screen.getByRole('button', { name: '変更' }))
  press({ key: 'v', code: 'KeyV' })
  await screen.findByText('Ctrl・Alt・Super のどれかと一緒に押してください')
  expect(screen.getByText('キーを押してください（Esc で取消）')).toBeTruthy()
  expect(api.setHotkey).not.toHaveBeenCalled()
  // 修飾キーだけなら待つ（エラーは消える）
  press({ key: 'Control', code: 'ControlLeft', ctrlKey: true })
  expect(screen.queryByText('Ctrl・Alt・Super のどれかと一緒に押してください')).toBeNull()
})

test('Esc cancels recording only', async () => {
  setup()
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  fireEvent.click(screen.getByRole('button', { name: '変更' }))
  await waitFor(() => expect(api.setRecording).toHaveBeenCalledWith(true))
  press({ key: 'Escape', code: 'Escape' })
  await waitFor(() => expect(api.setRecording).toHaveBeenLastCalledWith(false))
  expect(onClose).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: '変更' })).toBeTruthy()
  press({ key: 'Escape', code: 'Escape' })
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('unmounting while recording stops recording', async () => {
  setup()
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  fireEvent.click(screen.getByRole('button', { name: '変更' }))
  await waitFor(() => expect(api.setRecording).toHaveBeenCalledWith(true))
  cleanup()
  expect(api.setRecording).toHaveBeenLastCalledWith(false)
})

test('native radios switch mode and call setHotkey', async () => {
  setup({ ...accelStatus, mode: 'double-shift', accelerator: null })
  await screen.findByText('✓ Shift を 2 回押すと呼び出せます')
  expect((screen.getByRole('radio', { name: 'Shift を 2 回' }) as HTMLInputElement).checked).toBe(true)
  fireEvent.click(screen.getByRole('radio', { name: 'キーの組み合わせ' }))
  await waitFor(() => expect(api.setHotkey).toHaveBeenCalledWith('accelerator', 'Control+Alt+V'))
})

test('gnome hides double-shift', async () => {
  setup({ env: 'gnome', mode: 'accelerator', accelerator: 'Control+Alt+V', ok: true, command: 'x' })
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  expect(screen.queryByRole('radio', { name: 'Shift を 2 回' })).toBeNull()
  expect(screen.getByText('GNOME のキーボードショートカットに登録しています。Wayland では Shift 2 回は使えません。')).toBeTruthy()
})

test('gnome-missing offers register', async () => {
  setup({ env: 'gnome', mode: 'accelerator', accelerator: null, ok: false, problem: 'gnome-missing', command: 'x' })
  await screen.findByText('呼び出しキーが登録されていません')
  fireEvent.click(screen.getByRole('button', { name: '登録する' }))
  await waitFor(() => expect(api.resetHotkey).toHaveBeenCalled())
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
})

test('taken status and failed reset reasons', async () => {
  api.resetHotkey = vi.fn(async () => ({ ok: false, reason: 'conflict' }))
  setup({ ...accelStatus, ok: false, problem: 'taken' })
  await screen.findByText('このキーはほかのアプリが使っています')
  fireEvent.click(screen.getByRole('button', { name: '既定に戻す' }))
  await screen.findByText('空いている既定のキーがありません。「変更」で別のキーを選んでください')
})

test('manual shows command with copy', async () => {
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  setup({ env: 'manual', mode: 'accelerator', accelerator: null, ok: true, command: '"/opt/konai clipper" --toggle' })
  await screen.findByText('OS のキーボード設定で、次のコマンドをショートカットに登録してください。')
  expect(screen.getByText('"/opt/konai clipper" --toggle').tagName).toBe('CODE')
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'コピー' }))
  })
  expect(writeText).toHaveBeenCalledWith('"/opt/konai clipper" --toggle')
  await screen.findByText('コピーしました')
})

test('U6 no internal words', async () => {
  for (const status of [accelStatus, { ...accelStatus, env: 'gnome' as const }, { ...accelStatus, env: 'manual' as const }]) {
    cleanup()
    setup(status)
    await screen.findByRole('heading', { level: 2, name: '呼び出しキー' })
    await waitFor(() => expect(screen.queryByText('読み込み中…')).toBeNull())
    const text = document.body.textContent ?? ''
    for (const w of ['accelerator', 'uiohook', 'gsettings']) expect(text.toLowerCase()).not.toContain(w)
  }
})
