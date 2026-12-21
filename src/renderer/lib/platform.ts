/** 画面側から見た OS（キーの表示名を合わせるため）。process.platform と同じ値で返す */
export function rendererPlatform(): string {
  const p = (navigator.platform ?? '').toLowerCase()
  const ua = (navigator.userAgent ?? '').toLowerCase()
  if (p.startsWith('win') || ua.includes('windows')) return 'win32'
  if (p.startsWith('mac') || ua.includes('mac os')) return 'darwin'
  return 'linux'
}
