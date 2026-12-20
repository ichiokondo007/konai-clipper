import { test, expect } from 'vitest'
import { categoryOf, isNotionUrl, looksLikeCommand } from '../../src/main/items/category'

test('looksLikeCommand: known commands and prompts', () => {
  for (const t of ['kill 5638', 'npm run dist:linux', 'git push origin main', 'sudo dnf install x',
    '$ ls -la', 'PS> Get-ChildItem', 'docker compose up -d\ndocker ps', 'gh repo view --web'])
    expect(looksLikeCommand(t)).toBe(true)
})
test('looksLikeCommand: prose and long text are not commands', () => {
  for (const t of ['cd を買った', 'ls は一覧を出すコマンドです', 'Hello world', 'Make sure it works', 'please make it better',
    'kill\n'.repeat(6), '訴求', 'view --web'])
    expect(looksLikeCommand(t)).toBe(false)
})
test('isNotionUrl', () => {
  expect(isNotionUrl('https://www.notion.so/team/Page-123')).toBe(true)
  expect(isNotionUrl('https://foo.notion.site/x')).toBe(true)
  expect(isNotionUrl('https://notion.so.evil.com/x')).toBe(false)
  expect(isNotionUrl('https://github.com/x')).toBe(false)
})
test('categoryOf maps kinds', () => {
  const no = () => false, yes = () => true
  expect(categoryOf({ kind: 'code', text: 'const a = 1;\nf(a)', filePaths: null }, no)).toBe('cli')
  expect(categoryOf({ kind: 'text', text: 'npm test', filePaths: null }, no)).toBe('cli')
  expect(categoryOf({ kind: 'text', text: '今日の議事録', filePaths: null }, no)).toBe('text')
  expect(categoryOf({ kind: 'url', text: 'https://www.notion.so/a', filePaths: null }, no)).toBe('notion')
  expect(categoryOf({ kind: 'url', text: 'https://github.com/a', filePaths: null }, no)).toBe('url')
  expect(categoryOf({ kind: 'color', text: '#ff8800', filePaths: null }, no)).toBe('other')
  expect(categoryOf({ kind: 'image', text: null, filePaths: null }, no)).toBe('image')
  expect(categoryOf({ kind: 'file', text: null, filePaths: ['/a', '/b'] }, yes)).toBe('folder')
  expect(categoryOf({ kind: 'file', text: null, filePaths: ['/a', '/b'] }, (p) => p === '/a')).toBe('file')
  expect(categoryOf({ kind: 'file', text: null, filePaths: [] }, yes)).toBe('file')
})
