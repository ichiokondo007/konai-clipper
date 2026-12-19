import hljs from 'highlight.js/lib/common'

/** lang が highlight.js で扱える場合のみハイライト済み HTML を返す。それ以外は null。 */
export function highlighted(text: string, lang: string | null): string | null {
  if (!lang || !hljs.getLanguage(lang)) return null
  try {
    return hljs.highlight(text, { language: lang }).value
  } catch {
    return null
  }
}
