import type { Category, ItemKind } from '@shared/types'

const COMMANDS = new Set(
  `git npm npx pnpm yarn node python python3 pip pip3 sudo cd ls ll cat cp mv rm mkdir touch chmod chown grep rg find kill pkill ps top htop docker docker-compose kubectl gh ssh scp curl wget make cargo go apt apt-get dnf yum brew systemctl journalctl echo export source tar unzip code vim nano less tail head sed awk which wsl ln du df rsync claude`.split(' ')
)
const PROMPT = /^(\$ |> |PS> |PS [A-Za-z]:\\[^>]*> )/
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u

/** 1〜5 行の短いテキストが、シェルのコマンドらしいか。日本語を含む行があれば散文として false。 */
export function looksLikeCommand(text: string): boolean {
  const lines = text.split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l.trim() !== '')
  if (lines.length < 1 || lines.length > 5) return false
  let continued = false
  for (const line of lines) {
    if (line.length > 300 || KANA.test(line)) return false
    const t = line.trim()
    if (!continued) {
      const first = t.split(/\s/)[0]
      if (!PROMPT.test(t) && !COMMANDS.has(first)) return false
    }
    continued = t.endsWith('\\')
  }
  return true
}

export function isNotionUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return ['notion.so', 'notion.site'].some((d) => host === d || host.endsWith('.' + d))
  } catch {
    return false
  }
}

export function categoryOf(
  item: { kind: ItemKind; text: string | null; filePaths: string[] | null },
  isDir: (path: string) => boolean
): Category {
  switch (item.kind) {
    case 'code': return 'cli'
    case 'text': return looksLikeCommand(item.text ?? '') ? 'cli' : 'text'
    case 'url': return isNotionUrl(item.text ?? '') ? 'notion' : 'url'
    case 'color': return 'other'
    case 'image': return 'image'
    case 'file': {
      const ps = item.filePaths ?? []
      return ps.length > 0 && ps.every(isDir) ? 'folder' : 'file'
    }
  }
}
