/** ファイルやリンクをウィンドウへドロップすると、Chromium はそのページへ遷移してしまう。ドロップは常に無視する。 */
export function installDropGuard(doc: Document): () => void {
  const block = (e: Event): void => e.preventDefault()
  doc.addEventListener('dragover', block)
  doc.addEventListener('drop', block)
  return () => {
    doc.removeEventListener('dragover', block)
    doc.removeEventListener('drop', block)
  }
}
