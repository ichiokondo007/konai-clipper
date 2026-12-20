import type { Item } from '@shared/types'

const LANG_NAMES: Record<string, string> = {
  sql: 'SQL', typescript: 'TypeScript', javascript: 'JavaScript', json: 'JSON', xml: 'XML', html: 'HTML',
  css: 'CSS', python: 'Python', bash: 'Bash', shell: 'Shell', powershell: 'PowerShell', yaml: 'YAML',
  csharp: 'C#', cpp: 'C++', c: 'C', java: 'Java', go: 'Go', rust: 'Rust', php: 'PHP', ruby: 'Ruby',
  markdown: 'Markdown', diff: 'Diff', ini: 'INI', kotlin: 'Kotlin', swift: 'Swift'
}

function langName(lang: string): string {
  return LANG_NAMES[lang] ?? lang.charAt(0).toUpperCase() + lang.slice(1)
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
      return langName(item.lang)
  }
}

/** CLI のコマンド（テキストとして保存されたもの）。等幅で表示する */
export function isCommandText(item: Pick<Item, 'category' | 'kind'>): boolean {
  return item.category === 'cli' && item.kind === 'text'
}

/** カードの色帯に出す補足（画像の寸法、件数、言語名、文字数）。無ければ null。 */
export function cardDetail(item: Item): string | null {
  switch (item.category) {
    case 'image':
      return item.width && item.height ? `${item.width}×${item.height}` : null
    case 'file':
    case 'folder': {
      const n = item.filePaths?.length ?? 0
      return n > 1 ? `${n} 件` : null
    }
    case 'cli':
      if (item.kind === 'code' && item.lang) return langName(item.lang)
      return charCount(item)
    case 'text':
      return charCount(item)
    default:
      return null
  }
}

function charCount(item: Item): string {
  return `${[...(item.text ?? item.title)].length} 文字`
}
