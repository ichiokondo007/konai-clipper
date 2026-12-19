import hljs from 'highlight.js/lib/common'
import type { ItemKind } from '@shared/types'

export type TextKind = 'text' | 'code' | 'url' | 'color'

const URL_RE = /^https?:\/\/\S+$/
const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const FUNC_COLOR_RE = /^(rgba?|hsla?)\([^()]*\)$/i

// SQL scores only ~4 in highlight.js; ordinary prose tops out at ~3 (and usually 0).
const MIN_RELEVANCE = 4
const SYMBOL_RE = /[{};()=<>]/g
const MIN_SYMBOL_RATIO = 0.08
const TITLE_MAX = 80

function looksLikeCode(text: string): { lang: string } | null {
  let result = hljs.highlightAuto(text)
  // CSS ties with SQL on short queries; CSS cannot exist without braces, so fall back to the runner-up.
  if (result.language === 'css' && !text.includes('{') && result.secondBest) result = result.secondBest
  if (!result.language || result.relevance < MIN_RELEVANCE) return null
  const multiLine = text.trim().split('\n').length >= 2
  const symbols = text.match(SYMBOL_RE)?.length ?? 0
  if (symbols === 0) return null // code always has some of these; prose with no symbols never qualifies
  const dense = symbols / text.length >= MIN_SYMBOL_RATIO
  return multiLine || dense ? { lang: result.language } : null
}

export function classifyText(text: string): { kind: TextKind; lang: string | null } {
  const t = text.trim()
  if (!t.includes('\n') && URL_RE.test(t)) return { kind: 'url', lang: null }
  if (HEX_COLOR_RE.test(t) || FUNC_COLOR_RE.test(t)) return { kind: 'color', lang: null }
  const code = looksLikeCode(text)
  if (code) return { kind: 'code', lang: code.lang }
  return { kind: 'text', lang: null }
}

export function titleFor(input: {
  kind: ItemKind
  text?: string | null
  width?: number | null
  height?: number | null
  filePaths?: string[] | null
}): string {
  if (input.kind === 'image') return `画像 ${input.width ?? '?'}×${input.height ?? '?'}`
  if (input.kind === 'file') {
    const names = (input.filePaths ?? []).map((p) => p.split(/[\\/]/).filter(Boolean).pop() ?? p)
    if (names.length === 0) return 'ファイル'
    return names.length === 1 ? names[0] : `${names[0]} ほか ${names.length - 1} 件`
  }
  const line = (input.text ?? '').split('\n').map((l) => l.trim()).find((l) => l !== '') ?? ''
  const chars = [...line]
  return chars.length > TITLE_MAX ? chars.slice(0, TITLE_MAX).join('') + '…' : line
}
