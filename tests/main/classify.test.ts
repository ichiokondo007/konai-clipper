import { describe, test, expect } from 'vitest'
import { classifyText, titleFor } from '../../src/main/clipboard/classify'

describe('classifyText', () => {
  test.each([
    ['https://www.electronjs.org/docs/latest/api/clipboard', 'url'],
    ['  https://example.com/a?b=1  ', 'url'],
    ['see https://example.com', 'text'],
    ['#BD93F9', 'color'], ['#fff', 'color'], ['rgb(189, 147, 249)', 'color'], ['#Docker', 'text'],
    ['お世話になっております。サポート担当です。', 'text'],
    ['import { clipboard } from \'electron\'\nconst x = clipboard.readText();\nexport default x;', 'code'],
    ['SELECT content_type, COUNT(*)\nFROM clipboard_history\nGROUP BY content_type;', 'code'],
    ['お世話になっております。\n来週の打ち合わせの件ですが、水曜日の午後はいかがでしょうか。\nご都合をお知らせください。\nよろしくお願いいたします。', 'text'],
    ['Hello world, see you tomorrow.', 'text'],
    ['Thanks for the update.\nI will review the document and get back to you by Friday.\nBest regards, Tom', 'text'],
  ])('classifyText(%j) is %s', (input, kind) => expect(classifyText(input).kind).toBe(kind))

  test('code gets a language name', () => {
    expect(classifyText('SELECT a, COUNT(*)\nFROM t\nGROUP BY a;').lang).toBe('sql')
  })
  test('non-code has null lang', () => {
    expect(classifyText('Hello world, see you tomorrow.').lang).toBeNull()
  })
})

describe('titleFor', () => {
  test('text uses first non-empty line, cut at 80 chars', () => {
    expect(titleFor({ kind: 'text', text: '\n\n  ## 議事録\n本文' })).toBe('## 議事録')
    expect(titleFor({ kind: 'text', text: 'あ'.repeat(100) })).toBe('あ'.repeat(80) + '…')
  })
  test('image', () => expect(titleFor({ kind: 'image', width: 1920, height: 1080 })).toBe('画像 1920×1080'))
  test('files', () => {
    expect(titleFor({ kind: 'file', filePaths: ['/a/foo.txt'] })).toBe('foo.txt')
    expect(titleFor({ kind: 'file', filePaths: ['/a/foo.txt', '/a/b', '/a/c', '/a/d'] })).toBe('foo.txt ほか 3 件')
    expect(titleFor({ kind: 'file', filePaths: ['C:\\x\\foo.txt'] })).toBe('foo.txt')
  })
})
