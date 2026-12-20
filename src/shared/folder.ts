import type { Folder, FolderCounts } from './types'

export const MAX_FOLDER_DEPTH = 3
export const MAX_FOLDER_NAME = 40

export interface FolderNode { folder: Folder; depth: number; children: FolderNode[] }

/** 前後の空白を除いた名前。空・41 文字以上・`/` を含む場合は null */
export function normalizeFolderName(raw: string): string | null {
  const s = raw.trim()
  if (s === '' || [...s].length > MAX_FOLDER_NAME || s.includes('/')) return null
  return s
}

function chain(folders: Folder[], id: number | null): Folder[] {
  const out: Folder[] = []
  const seen = new Set<number>()
  let cur = id
  while (cur !== null && !seen.has(cur)) {
    seen.add(cur)
    const f = folders.find((x) => x.id === cur)
    if (!f) break
    out.unshift(f)
    cur = f.parentId
  }
  return out
}

/** 最上位が 1。見つからない id は 0 */
export function folderDepth(folders: Folder[], id: number): number {
  return chain(folders, id).length
}

export function folderPath(folders: Folder[], id: number | null): string {
  return chain(folders, id).map((f) => f.name).join('/')
}

/** 自分を含む */
export function subtreeIds(folders: Folder[], id: number): number[] {
  const out = [id]
  for (let i = 0; i < out.length; i++) {
    for (const f of folders) if (f.parentId === out[i] && !out.includes(f.id)) out.push(f.id)
  }
  return out
}

export function subtreeCount(folders: Folder[], counts: FolderCounts, id: number): number {
  return subtreeIds(folders, id).reduce((n, i) => n + (counts.byFolder[i] ?? 0), 0)
}

export function folderTree(folders: Folder[]): FolderNode[] {
  const build = (parentId: number | null, depth: number): FolderNode[] =>
    folders
      .filter((f) => f.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name, 'ja'))
      .map((folder) => ({ folder, depth, children: build(folder.id, depth + 1) }))
  return build(null, 1)
}
