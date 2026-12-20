import { ipcMain } from 'electron'
import type { CopyResult, Item, SearchQuery, Settings } from '@shared/types'
import type { ClipboardWatcher } from './clipboard/watcher'
import { textItem } from './clipboard/snapshot'
import type { ItemRepository } from './items/repository'

/** Upper bound for text pushed from the renderer (characters). */
export const MAX_COPY_TEXT = 5_000_000

export interface IpcDeps {
  repo: Pick<ItemRepository, 'search' | 'upsert' | 'get' | 'markUsed' | 'softDelete' | 'restore'>
  watcher: Pick<ClipboardWatcher, 'expectSelfWrite'>
  /** true if something was written to the clipboard */
  writeItem: (item: Item) => Promise<boolean>
  hideWindow: () => void
  getSettings: () => Settings
  /** renderer へ `items:changed` を送る */
  notifyChanged: () => void
}

export function createHandlers(deps: IpcDeps) {
  const { repo, watcher } = deps
  return {
    search: (q: SearchQuery): Item[] => repo.search(q),
    async copy(id: number): Promise<CopyResult> {
      const item = repo.get(id)
      if (!item) return { ok: false }
      watcher.expectSelfWrite(item.contentHash)
      if (!(await deps.writeItem(item))) return { ok: false } // nothing written: keep the window open and the order unchanged
      repo.markUsed(id)
      deps.hideWindow()
      deps.notifyChanged()
      return { ok: true }
    },
    async copyText(text: string): Promise<CopyResult> {
      if (text.trim() === '' || text.length > MAX_COPY_TEXT) return { ok: false, reason: 'invalid' }
      const { id } = repo.upsert(textItem(text))
      const item = repo.get(id)
      if (!item) return { ok: false, reason: 'write' }
      watcher.expectSelfWrite(item.contentHash)
      if (!(await deps.writeItem(item))) {
        deps.notifyChanged() // the new row stays in history, so the grid must show it; just don't reorder/close
        return { ok: false, reason: 'write' }
      }
      repo.markUsed(id)
      deps.hideWindow()
      deps.notifyChanged()
      return { ok: true }
    },
    delete: (id: number): void => repo.softDelete(id),
    restore: (id: number): void => repo.restore(id),
    hide: (): void => deps.hideWindow(),
    getSettings: (): Settings => deps.getSettings()
  }
}

export function registerIpc(deps: IpcDeps): void {
  const h = createHandlers(deps)
  ipcMain.handle('items:search', (_e, q: SearchQuery) => h.search(q))
  ipcMain.handle('items:copy', (_e, id: number) => h.copy(id))
  ipcMain.handle('items:copyText', (_e, text: unknown) => h.copyText(typeof text === 'string' ? text : ''))
  ipcMain.handle('items:delete', (_e, id: number) => h.delete(id))
  ipcMain.handle('items:restore', (_e, id: number) => h.restore(id))
  ipcMain.handle('window:hide', () => h.hide())
  ipcMain.handle('settings:get', () => h.getSettings())
}
