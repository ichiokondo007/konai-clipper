import { useCallback, useEffect, useState } from 'react'
import type { Folder, FolderCounts } from '@shared/types'

/** 区分の一覧と件数。項目・区分が変わった知らせ（onItemsChanged）でも読み直す */
export function useFolders(): { folders: Folder[]; counts: FolderCounts | null; reload: () => void } {
  const [folders, setFolders] = useState<Folder[]>([])
  const [counts, setCounts] = useState<FolderCounts | null>(null)
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => window.clipper.onItemsChanged(reload), [reload])

  useEffect(() => {
    let stale = false
    Promise.all([window.clipper.listFolders(), window.clipper.folderCounts()])
      .then(([f, c]) => {
        if (stale) return
        setFolders(f)
        setCounts(c)
      })
      .catch((err) => console.error('folders failed', err))
    return () => {
      stale = true
    }
  }, [version])

  return { folders, counts, reload }
}
