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
  render(<SettingsPanel onClose={onClose} platform="linux" />)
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
    updateSettings: vi.fn(async (p: Partial<Settings>) => ({ ...settings, ...p })),
    retentionPreview: vi.fn(async () => 0),
    clearPreview: vi.fn(async () => ({ count: 0, samples: [] })),
    clearHistory: vi.fn(async () => []),
    restoreMany: vi.fn(async () => {}),
    historyCount: vi.fn(async () => 3210),
    onItemsChanged: vi.fn(() => () => {})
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

test('native radio back to Shift 2 回 calls setHotkey(double-shift)', async () => {
  api.setHotkey = vi.fn(async () => ({ ok: true, status: { ...accelStatus, mode: 'double-shift', accelerator: 'Control+Alt+V' } }))
  setup()
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  fireEvent.click(screen.getByRole('radio', { name: 'Shift を 2 回' }))
  await screen.findByText('✓ Shift を 2 回押すと呼び出せます')
  expect(api.setHotkey).toHaveBeenCalledWith('double-shift')
  expect((screen.getByRole('radio', { name: 'Shift を 2 回' }) as HTMLInputElement).checked).toBe(true)
  expect(screen.queryByRole('button', { name: '変更' })).toBeNull()
})

test('U3 a taken key after choosing the combination keeps the choice and lets you record another', async () => {
  const doubleShift = { ...accelStatus, mode: 'double-shift' as const }
  api.setHotkey = vi.fn(async (mode: string, a?: string) =>
    a === 'Control+Alt+K' ? { ok: true, status: { ...accelStatus, accelerator: 'Control+Alt+K' } } : { ok: false, reason: 'taken' }
  )
  setup(doubleShift)
  await screen.findByText('✓ Shift を 2 回押すと呼び出せます')
  fireEvent.click(screen.getByRole('radio', { name: 'キーの組み合わせ' }))
  await screen.findByText('Ctrl + Alt + V はほかのアプリが使っています。「変更」を押して別のキーを選んでください')
  // 選んだほうのまま。今動いているのは Shift 2 回（状態行）
  expect((screen.getByRole('radio', { name: 'キーの組み合わせ' }) as HTMLInputElement).checked).toBe(true)
  expect(screen.getByText('✓ Shift を 2 回押すと呼び出せます')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '変更' }))
  press({ key: 'k', code: 'KeyK', ctrlKey: true, altKey: true })
  await screen.findByText('✓ Ctrl + Alt + K で呼び出せます')
  expect(api.setHotkey).toHaveBeenLastCalledWith('accelerator', 'Control+Alt+K')
  expect(screen.queryByRole('alert')).toBeNull()
  expect((screen.getByRole('radio', { name: 'キーの組み合わせ' }) as HTMLInputElement).checked).toBe(true)
})

test('S1 a GNOME conflict without a nameable partner gives a plain message', async () => {
  api.setHotkey = vi.fn(async () => ({ ok: false, reason: 'conflict' }))
  setup({ env: 'gnome', mode: 'accelerator', accelerator: 'Control+Alt+V', ok: true, command: 'x' })
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  fireEvent.click(screen.getByRole('button', { name: '変更' }))
  press({ key: 'v', code: 'KeyV', metaKey: true })
  await screen.findByText('GNOME のほかのショートカットと同じキーです。別のキーを選んでください')
})

test('gnome hides double-shift', async () => {
  setup({ env: 'gnome', mode: 'accelerator', accelerator: 'Control+Alt+V', ok: true, command: 'x' })
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  expect(screen.queryByRole('radio', { name: 'Shift を 2 回' })).toBeNull()
  expect(screen.getByText('GNOME のキーボードショートカットに登録しています。Wayland では Shift 2 回は使えません。')).toBeTruthy()
})

test('S3 gnome-missing does not look registered and offers one register button', async () => {
  setup({ env: 'gnome', mode: 'accelerator', accelerator: null, ok: false, problem: 'gnome-missing', command: 'x' })
  await screen.findByText('呼び出しキーが登録されていません')
  // 設定ファイルのキー（Ctrl+Alt+V）を登録済みのように出さない
  expect(screen.queryByText('Ctrl + Alt + V')).toBeNull()
  expect(screen.queryByText(/登録しています/)).toBeNull()
  expect(screen.queryByRole('button', { name: '既定に戻す' })).toBeNull()
  expect(screen.getAllByRole('button', { name: '登録する' })).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'キーを選んで登録' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '登録する' }))
  await waitFor(() => expect(api.resetHotkey).toHaveBeenCalled())
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  expect(screen.getByRole('button', { name: '既定に戻す' })).toBeTruthy()
})

test('S3 gnome-missing: a chosen key registers it; no free default says which button to use', async () => {
  api.resetHotkey = vi.fn(async () => ({ ok: false, reason: 'conflict' }))
  api.setHotkey = vi.fn(async () => ({ ok: true, status: { env: 'gnome', mode: 'accelerator', accelerator: 'Control+Alt+K', ok: true, command: 'x' } }))
  setup({ env: 'gnome', mode: 'accelerator', accelerator: null, ok: false, problem: 'gnome-missing', command: 'x' })
  fireEvent.click(await screen.findByRole('button', { name: '登録する' }))
  await screen.findByText('空いている既定のキーがありません。「キーを選んで登録」で別のキーを選んでください')
  fireEvent.click(screen.getByRole('button', { name: 'キーを選んで登録' }))
  press({ key: 'k', code: 'KeyK', ctrlKey: true, altKey: true })
  await screen.findByText('✓ Ctrl + Alt + K で呼び出せます')
  expect(api.setHotkey).toHaveBeenCalledWith('accelerator', 'Control+Alt+K')
  expect(screen.getByText('GNOME のキーボードショートカットに登録しています。Wayland では Shift 2 回は使えません。')).toBeTruthy()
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

test('recording stops when focus leaves the recorder', async () => {
  setup()
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  fireEvent.click(screen.getByRole('button', { name: '変更' }))
  const rec = await screen.findByRole('button', { name: 'キーを押してください（Esc で取消）' })
  await waitFor(() => expect(api.setRecording).toHaveBeenCalledWith(true))
  fireEvent.blur(rec)
  await waitFor(() => expect(api.setRecording).toHaveBeenLastCalledWith(false))
  expect(screen.getByRole('button', { name: '変更' })).toBeTruthy()
})

test('recording stops on a click elsewhere', async () => {
  setup()
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  fireEvent.click(screen.getByRole('button', { name: '変更' }))
  await waitFor(() => expect(api.setRecording).toHaveBeenCalledWith(true))
  fireEvent.pointerDown(screen.getByRole('heading', { level: 1, name: '設定' }))
  await waitFor(() => expect(api.setRecording).toHaveBeenLastCalledWith(false))
  expect(screen.getByRole('button', { name: '変更' })).toBeTruthy()
})

// ─ 履歴 ─

const enter = (el: HTMLElement): void => {
  fireEvent.keyDown(el, { key: 'Enter', code: 'Enter' })
}

async function limitInput(name: '保存する件数' | '保存する日数'): Promise<HTMLInputElement> {
  const input = (await screen.findByLabelText(name)) as HTMLInputElement
  await waitFor(() => expect(input.value).not.toBe(''))
  return input
}

test('history section shows limits and count with separators', async () => {
  setup()
  expect((await limitInput('保存する件数')).value).toBe('10000')
  expect((await limitInput('保存する日数')).value).toBe('90')
  await screen.findByText('いま 3,210 件（ピンとスニペットは数に含めず、消えません）')
})

test('typing does not call any API until confirmed', async () => {
  setup()
  const input = await limitInput('保存する件数')
  fireEvent.change(input, { target: { value: '200' } })
  fireEvent.change(input, { target: { value: '2000' } })
  expect(api.retentionPreview).not.toHaveBeenCalled()
  expect(api.updateSettings).not.toHaveBeenCalled()
  fireEvent.blur(input)
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ maxItems: 2000 }))
  expect(api.retentionPreview).toHaveBeenCalledWith(2000, 90)
})

test('U4 lowering limit confirms with count', async () => {
  api.retentionPreview = vi.fn(async () => 1210)
  setup()
  const input = await limitInput('保存する件数')
  fireEvent.change(input, { target: { value: '2000' } })
  enter(input)
  const dialog = await screen.findByRole('dialog', { name: '確認' })
  expect(dialog.textContent).toContain('今ある履歴のうち 1,210 件が削除されます。ピンとスニペットは残ります。')
  expect(screen.getByRole('button', { name: '削除して変更' })).toBeTruthy()
  // 確認中のフォーカス移動（blur）で二重に聞かない
  expect(screen.getAllByRole('dialog', { name: '確認' })).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '確認' })).toBeNull())
  expect(input.value).toBe('10000')
  expect(api.updateSettings).not.toHaveBeenCalled()
})

test('U4 confirming the lower limit saves it', async () => {
  api.retentionPreview = vi.fn(async () => 5)
  setup()
  const input = await limitInput('保存する日数')
  input.focus()
  fireEvent.change(input, { target: { value: '30' } })
  enter(input)
  await screen.findByRole('dialog', { name: '確認' })
  fireEvent.click(screen.getByRole('button', { name: '削除して変更' }))
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ maxDays: 30 }))
  expect(api.retentionPreview).toHaveBeenCalledWith(10000, 30)
  await waitFor(() => expect(document.activeElement).toBe(input))
})

test('Esc in the confirm dialog cancels it without closing settings', async () => {
  api.retentionPreview = vi.fn(async () => 5)
  setup()
  const input = await limitInput('保存する日数')
  fireEvent.change(input, { target: { value: '30' } })
  enter(input)
  await screen.findByRole('dialog', { name: '確認' })
  press({ key: 'Escape', code: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '確認' })).toBeNull())
  expect(onClose).not.toHaveBeenCalled()
  expect(input.value).toBe('90')
})

test('clamps out-of-range limits', async () => {
  setup()
  const input = await limitInput('保存する件数')
  fireEvent.change(input, { target: { value: '5' } })
  enter(input)
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ maxItems: 100 }))
  await screen.findByText('100〜100000 の範囲にしました')
  expect(input.value).toBe('100')
  const days = await limitInput('保存する日数')
  fireEvent.change(days, { target: { value: '99999' } })
  enter(days)
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ maxDays: 3650 }))
  await screen.findByText('1〜3650 の範囲にしました')
})

test('an empty limit reverts and asks for a number', async () => {
  setup()
  const input = await limitInput('保存する件数')
  fireEvent.change(input, { target: { value: '' } })
  enter(input)
  await screen.findByText('数字を入れてください')
  expect(input.value).toBe('10000')
  expect(input.getAttribute('aria-invalid')).toBe('true')
  fireEvent.blur(input)
  await act(async () => {})
  expect(api.retentionPreview).not.toHaveBeenCalled()
  expect(api.updateSettings).not.toHaveBeenCalled()
  // 書き直すと一言は消える
  fireEvent.change(input, { target: { value: '2' } })
  expect(screen.queryByText('数字を入れてください')).toBeNull()
})

test('a failed save reverts the limit and says so', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  api.updateSettings = vi.fn(async () => {
    throw new Error('ipc')
  })
  setup()
  const input = await limitInput('保存する日数')
  fireEvent.change(input, { target: { value: '120' } })
  enter(input)
  await screen.findByText('保存できませんでした')
  expect(input.value).toBe('90')
  expect(api.updateSettings).toHaveBeenCalledWith({ maxDays: 120 })
  err.mockRestore()
})

test('confirming the same value calls nothing', async () => {
  setup()
  const input = await limitInput('保存する件数')
  enter(input)
  fireEvent.blur(input)
  await act(async () => {})
  expect(api.retentionPreview).not.toHaveBeenCalled()
  expect(api.updateSettings).not.toHaveBeenCalled()
})

// ─ 履歴を消す ─

async function keywordInput(): Promise<HTMLInputElement> {
  return (await screen.findByPlaceholderText('キーワード（空ならすべて）')) as HTMLInputElement
}

async function previewGit(): Promise<void> {
  api.clearPreview = vi.fn(async (k: string) => (k === 'git' ? { count: 2, samples: ['git status', 'git log'] } : { count: 9, samples: [] }))
  api.clearHistory = vi.fn(async () => [11, 12])
  setup()
  const kw = await keywordInput()
  expect(screen.getByLabelText('消す履歴のキーワード')).toBe(kw)
  vi.useFakeTimers()
  try {
    fireEvent.change(kw, { target: { value: 'git' } })
    await act(async () => {
      vi.advanceTimersByTime(199)
    })
    expect(api.clearPreview).not.toHaveBeenCalledWith('git')
    await act(async () => {
      vi.advanceTimersByTime(1)
    })
  } finally {
    vi.useRealTimers()
  }
  await screen.findByText('一致: 2 件')
  expect(screen.getByText('「git status」')).toBeTruthy()
}

test('U4 U7 keyword clear is undoable from the keyboard', async () => {
  await previewGit()
  fireEvent.click(screen.getByRole('button', { name: '2 件を消す' }))
  await waitFor(() => expect(api.clearHistory).toHaveBeenCalledWith('git'))
  expect(screen.queryByRole('dialog', { name: '確認' })).toBeNull()
  await screen.findByText('2 件を消しました')
  const undo = screen.getByRole('button', { name: '元に戻す' })
  // 消した直後は「元に戻す」にフォーカスがある（Enter で戻せる）
  expect(document.activeElement).toBe(undo)
  // 古い件数のままもう一度押させない
  expect((screen.getByRole('button', { name: /件を消す/ }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(undo)
  expect(api.restoreMany).toHaveBeenCalledWith([11, 12])
  await screen.findByText('元に戻しました')
  expect(screen.queryByRole('button', { name: '元に戻す' })).toBeNull()
  expect(screen.getByRole('dialog', { name: '設定' }).contains(document.activeElement)).toBe(true)
})

test('S2 after clear and after undo the preview and the count refresh by themselves', async () => {
  // 本体の履歴を真似る。items:changed は届かない（onItemsChanged は何もしない偽物のまま）
  let left = 5
  api.clearPreview = vi.fn(async () => ({ count: left, samples: [] }))
  api.historyCount = vi.fn(async () => 3200 + left)
  api.clearHistory = vi.fn(async () => {
    left = 0
    return [1, 2, 3, 4, 5]
  })
  api.restoreMany = vi.fn(async () => {
    left = 5
  })
  setup()
  await screen.findByText('一致: 5 件')
  await screen.findByText('いま 3,205 件（ピンとスニペットは数に含めず、消えません）')
  fireEvent.click(screen.getByRole('button', { name: '5 件を消す' }))
  await screen.findByRole('dialog', { name: '確認' })
  fireEvent.click(screen.getByRole('button', { name: '消す' }))
  await screen.findByText('5 件を消しました')
  await screen.findByText('一致: 0 件')
  await screen.findByText('いま 3,200 件（ピンとスニペットは数に含めず、消えません）')
  fireEvent.click(screen.getByRole('button', { name: '元に戻す' }))
  await screen.findByText('元に戻しました')
  await screen.findByText('一致: 5 件')
  await screen.findByText('いま 3,205 件（ピンとスニペットは数に含めず、消えません）')
  expect((screen.getByRole('button', { name: '5 件を消す' }) as HTMLButtonElement).disabled).toBe(false)
})

test('S4 the clear button looks destructive', async () => {
  api.clearPreview = vi.fn(async () => ({ count: 3, samples: [] }))
  setup()
  const btn = await screen.findByRole('button', { name: '3 件を消す' })
  expect(btn.className).toContain('text-danger')
  expect(btn.className).toContain('border-danger')
})

test('U4 the undo stays for 60 seconds', async () => {
  await previewGit()
  vi.useFakeTimers()
  try {
    fireEvent.click(screen.getByRole('button', { name: '2 件を消す' }))
    await act(async () => {})
    expect(screen.getByRole('button', { name: '元に戻す' })).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(screen.getByRole('button', { name: '元に戻す' })).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(54_000)
    })
    expect(screen.getByRole('button', { name: '元に戻す' })).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(1_100)
    })
    expect(screen.queryByRole('button', { name: '元に戻す' })).toBeNull()
    expect(screen.queryByText('2 件を消しました')).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

test('a failed restore says so', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  api.restoreMany = vi.fn(async () => {
    throw new Error('ipc')
  })
  await previewGit()
  fireEvent.click(screen.getByRole('button', { name: '2 件を消す' }))
  fireEvent.click(await screen.findByRole('button', { name: '元に戻す' }))
  await screen.findByText('元に戻せませんでした')
  err.mockRestore()
})

test('clear all asks first', async () => {
  api.clearPreview = vi.fn(async () => ({ count: 1234, samples: ['a', 'b', 'c'] }))
  api.clearHistory = vi.fn(async () => [1, 2, 3])
  setup()
  await keywordInput()
  await screen.findByText('一致: 1,234 件')
  fireEvent.click(screen.getByRole('button', { name: '1,234 件を消す' }))
  const dialog = await screen.findByRole('dialog', { name: '確認' })
  expect(dialog.textContent).toContain('履歴 1,234 件をすべて消します。ピンとスニペットは残ります。')
  expect(api.clearHistory).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '消す' }))
  await waitFor(() => expect(api.clearHistory).toHaveBeenCalledWith(''))
  await screen.findByText('3 件を消しました')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '元に戻す' }))
})

test('clear all can be cancelled', async () => {
  api.clearPreview = vi.fn(async () => ({ count: 4, samples: [] }))
  setup()
  await screen.findByText('一致: 4 件')
  fireEvent.click(screen.getByRole('button', { name: '4 件を消す' }))
  await screen.findByRole('dialog', { name: '確認' })
  fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '確認' })).toBeNull())
  expect(api.clearHistory).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: '元に戻す' })).toBeNull()
})

test('0 件 disables button', async () => {
  setup()
  await screen.findByText('一致: 0 件')
  expect((screen.getByRole('button', { name: '0 件を消す' }) as HTMLButtonElement).disabled).toBe(true)
})

test('button waits for the preview of the new keyword', async () => {
  api.clearPreview = vi.fn(async () => ({ count: 4, samples: [] }))
  setup()
  await screen.findByText('一致: 4 件')
  fireEvent.change(await keywordInput(), { target: { value: 'x' } })
  expect((screen.getByRole('button', { name: '4 件を消す' }) as HTMLButtonElement).disabled).toBe(true)
  await waitFor(() => expect(api.clearPreview).toHaveBeenCalledWith('x'))
  await waitFor(() => expect((screen.getByRole('button', { name: '4 件を消す' }) as HTMLButtonElement).disabled).toBe(false))
})

// ─ 記録と表示 ─

test('U5 pause, theme and autostart apply at once', async () => {
  setup()
  const pause = (await screen.findByRole('checkbox', { name: '記録を一時停止（コピーしても履歴に残しません）' })) as HTMLInputElement
  await waitFor(() => expect(pause.checked).toBe(false))
  fireEvent.click(pause)
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ paused: true }))
  await waitFor(() => expect(pause.checked).toBe(true))
  expect((screen.getByRole('radio', { name: 'OS に従う' }) as HTMLInputElement).checked).toBe(true)
  fireEvent.click(screen.getByRole('radio', { name: 'ダーク' }))
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ theme: 'dark' }))
  fireEvent.click(screen.getByRole('radio', { name: 'ライト' }))
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ theme: 'light' }))
  const auto = screen.getByRole('checkbox', { name: 'ログイン時に起動' }) as HTMLInputElement
  expect(auto.checked).toBe(true)
  fireEvent.click(auto)
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ autostart: false }))
  expect(screen.queryByText('保存できませんでした')).toBeNull()
})

test('a failed toggle stays as it was and says so', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  api.updateSettings = vi.fn(async () => {
    throw new Error('ipc')
  })
  setup()
  const auto = (await screen.findByRole('checkbox', { name: 'ログイン時に起動' })) as HTMLInputElement
  fireEvent.click(auto)
  await screen.findByText('保存できませんでした')
  expect(auto.checked).toBe(true)
  expect((screen.getByRole('radio', { name: 'OS に従う' }) as HTMLInputElement).checked).toBe(true)
  err.mockRestore()
})

test('U7 sections are headed and Tab stays inside the panel', async () => {
  setup()
  await screen.findByText('✓ Ctrl + Alt + V で呼び出せます')
  for (const name of ['呼び出しキー', '履歴', '履歴を消す', '記録と表示']) expect(screen.getByRole('heading', { level: 2, name })).toBeTruthy()
  const back = screen.getByRole('button', { name: '← 戻る' })
  back.focus()
  press({ key: 'Tab', code: 'Tab', shiftKey: true })
  const panel = screen.getByRole('dialog', { name: '設定' })
  expect(panel.contains(document.activeElement)).toBe(true)
  expect(document.activeElement).not.toBe(back)
  press({ key: 'Tab', code: 'Tab' })
  expect(document.activeElement).toBe(back)
})

test('U6 no internal words in the whole panel', async () => {
  api.clearPreview = vi.fn(async () => ({ count: 2, samples: ['x'] }))
  setup()
  await screen.findByText('一致: 2 件')
  await screen.findByText('いま 3,210 件（ピンとスニペットは数に含めず、消えません）')
  const text = (document.body.textContent ?? '').toLowerCase()
  for (const w of ['accelerator', 'uiohook', 'gsettings', 'maxitems', 'maxdays', 'retention']) expect(text).not.toContain(w)
})

test('Esc in the keyword box clears it first, then closes', async () => {
  setup()
  const kw = await keywordInput()
  fireEvent.change(kw, { target: { value: 'git' } })
  fireEvent.keyDown(kw, { key: 'Escape', code: 'Escape' })
  expect(kw.value).toBe('')
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.keyDown(kw, { key: 'Escape', code: 'Escape' })
  expect(onClose).toHaveBeenCalledTimes(1)
})
