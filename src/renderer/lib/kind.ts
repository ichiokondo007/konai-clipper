import type { Item } from '@shared/types'

const LANG_NAMES: Record<string, string> = {
  sql: 'SQL', typescript: 'TypeScript', javascript: 'JavaScript', json: 'JSON', xml: 'XML', html: 'HTML',
  css: 'CSS', python: 'Python', bash: 'Bash', shell: 'Shell', powershell: 'PowerShell', yaml: 'YAML',
  csharp: 'C#', cpp: 'C++', c: 'C', java: 'Java', go: 'Go', rust: 'Rust', php: 'PHP', ruby: 'Ruby',
  markdown: 'Markdown', diff: 'Diff', ini: 'INI', kotlin: 'Kotlin', swift: 'Swift'
}

export function kindLabel(item: Pick<Item, 'kind' | 'lang'>): string {
  switch (item.kind) {
    case 'text': return 'テキスト'
    case 'url': return 'URL'
    case 'color': return '色'
    case 'image': return '画像'
    case 'file': return 'ファイル'
    case 'code':
      if (!item.lang) return 'コード'
      return LANG_NAMES[item.lang] ?? item.lang.charAt(0).toUpperCase() + item.lang.slice(1)
  }
}
