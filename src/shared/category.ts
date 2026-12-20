import type { Category } from './types'

export const CATEGORY_LABELS: Record<Category, string> = {
  text: 'テキスト', cli: 'CLI', url: 'URL リンク', notion: 'Notion リンク',
  file: 'ファイル', folder: 'フォルダ', image: '画像', other: 'その他'
}
