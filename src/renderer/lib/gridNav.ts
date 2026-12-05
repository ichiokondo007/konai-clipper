export type NavKey = 'left' | 'right' | 'up' | 'down'

/** カード選択の移動。左右は端で止まり（折り返さない）、上下は列数ぶん。範囲外へは動かない。 */
export function moveSelection(index: number, key: NavKey, columns: number, count: number): number {
  const next = index + (key === 'left' ? -1 : key === 'right' ? 1 : key === 'up' ? -columns : columns)
  return next < 0 || next >= count ? index : next
}
