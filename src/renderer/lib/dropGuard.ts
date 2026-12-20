/** カードをドラッグしたときのデータの型。区分の行はこの型があるドロップだけ受け付ける */
export const ITEM_DRAG_TYPE = 'application/x-konai-item'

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
