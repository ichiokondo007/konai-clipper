import { ipcMain } from 'electron'
import type { Item, SearchQuery, Settings } from '@shared/types'
import type { ClipboardWatcher } from './clipboard/watcher'
import type { ItemRepository } from './items/repository'

export interface IpcDeps {
  repo: Pick<ItemRepository, 'search' | 'get' | 'markUsed' | 'softDelete' | 'restore'>
  watcher: Pick<ClipboardWatcher, 'expectSelfWrite'>
  writeItem: (item: Item) => Promise<void>
  hideWindow: () => void
  getSettings: () => Settings
  /** renderer へ `items:changed` を送る */
  notifyChanged: () => void
}

export function createHandlers(deps: IpcDeps) {
  const { repo, watcher } = deps
  return {
    search: (q: SearchQuery): Item[] => repo.search(q),
    async copy(id: number): Promise<void> {
      const item = repo.get(id)
      if (!item) return
      watcher.expectSelfWrite(item.contentHash)
      await deps.writeItem(item)
      repo.markUsed(id)
      deps.hideWindow()
      deps.notifyChanged()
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
  ipcMain.handle('items:delete', (_e, id: number) => h.delete(id))
  ipcMain.handle('items:restore', (_e, id: number) => h.restore(id))
  ipcMain.handle('window:hide', () => h.hide())
  ipcMain.handle('settings:get', () => h.getSettings())
}
