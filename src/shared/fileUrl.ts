const PREFIX = 'clip-file://local/'

/** 画像表示用 URL。パスはホスト部ではなく pathname に載せる（ホスト部は小文字化・検証されるため）。 */
export function fileUrl(path: string): string {
  return PREFIX + encodeURIComponent(path)
}

/** fileUrl の逆変換。形式が違えば null。 */
export function parseFileUrl(url: string): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== 'clip-file:' || u.hostname !== 'local') return null
  try {
    const p = decodeURIComponent(u.pathname.slice(1))
    return p === '' ? null : p
  } catch {
    return null
  }
}
