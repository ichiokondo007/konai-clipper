import { describe, test, expect } from 'vitest'
import {
  DEFAULT_ACCELERATORS, KEY_ERROR_TEXT, displayAccelerator, fromGnome, fromKeyEvent, gnomeConflictLabel, sameGnomeBinding, toGnome,
  type KeyLike
} from '../../src/shared/shortcut'

const ev = (o: Partial<KeyLike>): KeyLike => ({
  key: '', code: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...o
})

describe('fromKeyEvent', () => {
  test('letters, digits, F keys, Space', () => {
    expect(fromKeyEvent(ev({ key: 'v', code: 'KeyV', ctrlKey: true, altKey: true }))).toEqual({ ok: true, accelerator: 'Control+Alt+V' })
    expect(fromKeyEvent(ev({ key: '¡', code: 'Digit1', altKey: true }))).toEqual({ ok: true, accelerator: 'Alt+1' })
    expect(fromKeyEvent(ev({ key: 'F8', code: 'F8' }))).toEqual({ ok: true, accelerator: 'F8' })
    expect(fromKeyEvent(ev({ key: ' ', code: 'Space', ctrlKey: true }))).toEqual({ ok: true, accelerator: 'Control+Space' })
  })
  test('modifier order is Control+Alt+Shift+Super; meta is Super', () => {
    expect(fromKeyEvent(ev({ key: 'V', code: 'KeyV', metaKey: true, shiftKey: true }))).toEqual({ ok: true, accelerator: 'Shift+Super+V' })
    expect(fromKeyEvent(ev({ key: 'V', code: 'KeyV', metaKey: true, shiftKey: true, altKey: true, ctrlKey: true })))
      .toEqual({ ok: true, accelerator: 'Control+Alt+Shift+Super+V' })
  })
  test('rejects: need-modifier / modifier-only / unsupported', () => {
    expect(fromKeyEvent(ev({ key: 'v', code: 'KeyV' }))).toEqual({ ok: false, reason: 'need-modifier' })
    expect(fromKeyEvent(ev({ key: 'V', code: 'KeyV', shiftKey: true }))).toEqual({ ok: false, reason: 'need-modifier' })
    expect(fromKeyEvent(ev({ key: 'Control', code: 'ControlLeft', ctrlKey: true }))).toEqual({ ok: false, reason: 'modifier-only' })
    expect(fromKeyEvent(ev({ key: 'Meta', code: 'MetaLeft', metaKey: true }))).toEqual({ ok: false, reason: 'modifier-only' })
    expect(fromKeyEvent(ev({ key: ';', code: 'Semicolon', ctrlKey: true }))).toEqual({ ok: false, reason: 'unsupported' })
    expect(fromKeyEvent(ev({ key: 'Escape', code: 'Escape', ctrlKey: true }))).toEqual({ ok: false, reason: 'unsupported' })
  })
})

describe('GNOME conversion', () => {
  test('toGnome', () => {
    expect(toGnome('Control+Alt+V')).toBe('<Control><Alt>v')
    expect(toGnome('Shift+Super+V')).toBe('<Shift><Super>v')
    expect(toGnome('Control+Space')).toBe('<Control>space')
    expect(toGnome('F8')).toBe('F8')
    expect(toGnome('Alt+1')).toBe('<Alt>1')
  })
  test('fromGnome', () => {
    expect(fromGnome('<Primary><Alt>v')).toBe('Control+Alt+V')
    expect(fromGnome('<Super><Shift>v')).toBe('Shift+Super+V')
    expect(fromGnome('<Control>space')).toBe('Control+Space')
    expect(fromGnome('')).toBeNull()
    expect(fromGnome('<Control>')).toBeNull()
    expect(fromGnome('<Control>semicolon')).toBeNull()
    expect(fromGnome('disabled')).toBeNull()
  })
  test('round trip', () => {
    for (const a of ['Control+Alt+V', 'Shift+Super+V', 'Control+Alt+C', 'Control+Space', 'F12', 'Alt+PageDown']) expect(fromGnome(toGnome(a))).toBe(a)
  })
  test('sameGnomeBinding ignores case and modifier order', () => {
    expect(sameGnomeBinding('<Alt><Control>V', '<Control><Alt>v')).toBe(true)
    expect(sameGnomeBinding('<Primary><Alt>v', '<Control><Alt>v')).toBe(true)
    expect(sameGnomeBinding('<Control><Alt>c', '<Control><Alt>v')).toBe(false)
  })
})

describe('display', () => {
  test('displayAccelerator', () => {
    expect(displayAccelerator('Shift+Super+V', 'win32')).toBe('Shift + Win + V')
    expect(displayAccelerator('Shift+Super+V', 'linux')).toBe('Shift + Super + V')
    expect(displayAccelerator('Control+Alt+V', 'linux')).toBe('Ctrl + Alt + V')
    expect(displayAccelerator('CommandOrControl+Shift+V', 'linux')).toBe('Ctrl + Shift + V')
  })
  test('constants', () => {
    expect(DEFAULT_ACCELERATORS).toEqual(['Control+Alt+V', 'Shift+Super+V', 'Control+Alt+C'])
    expect(KEY_ERROR_TEXT['need-modifier']).toBe('Ctrl・Alt・Super のどれかと一緒に押してください')
    expect(KEY_ERROR_TEXT.unsupported).toBe('このキーは使えません')
  })
})

describe('gnomeConflictLabel', () => {
  test('S1 maps common GNOME key ids to Japanese labels', () => {
    const cases: Record<string, string> = {
      'toggle-message-tray': '通知一覧を開く',
      'toggle-overview': 'アクティビティ',
      'switch-input-source': '入力ソースの切り替え',
      screenshot: 'スクリーンショット',
      'show-screenshot-ui': 'スクリーンショット',
      'toggle-application-view': 'アプリ一覧',
      'panel-run-dialog': 'コマンド実行',
      close: 'ウィンドウを閉じる',
      minimize: 'ウィンドウを最小化',
      'show-desktop': 'デスクトップを表示',
      'switch-applications': 'ウィンドウの切り替え',
      'switch-windows': 'ウィンドウの切り替え'
    }
    for (const [id, label] of Object.entries(cases)) expect(gnomeConflictLabel({ kind: 'gnome', name: id })).toBe(label)
  })
  test('unknown GNOME ids give no label (the id is never shown)', () => {
    expect(gnomeConflictLabel({ kind: 'gnome', name: 'toggle-quick-settings' })).toBeNull()
  })
  test('custom bindings use their own name; an unnamed one gives no label', () => {
    expect(gnomeConflictLabel({ kind: 'custom', name: 'ターミナル' })).toBe('ターミナル')
    expect(gnomeConflictLabel({ kind: 'custom', name: '  ' })).toBeNull()
    // カスタムの名前が GNOME のキー名と同じでも、利用者が付けた名前なのでそのまま出す
    expect(gnomeConflictLabel({ kind: 'custom', name: 'close' })).toBe('close')
  })
})
