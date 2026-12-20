import { ipcMain } from 'electron'
import type { CategoryCounts, CopyResult, Item, SearchQuery, Settings, UiPatch } from '@shared/types'
import type { ClipboardWatcher } from './clipboard/watcher'
import { textItem } from './clipboard/snapshot'
import type { ItemRepository } from './items/repository'

/** Upper bound for text pushed from the renderer (characters). */
export const MAX_COPY_TEXT = 5_000_000

export interface IpcDeps {
  repo: Pick<ItemRepository, 'search' | 'countByCategory' | 'upsert' | 'get' | 'markUsed' | 'softDelete' | 'restore'>
  watcher: Pick<ClipboardWatcher, 'expectSelfWrite'>
  /** true if something was written to the clipboard */
  writeItem: (item: Item) => Promise<boolean>
  hideWindow: () => void
  getSettings: () => Settings
  /** renderer へ `items:changed` を送る */
  notifyChanged: () => void
  updateSettings: (patch: Partial<Settings>) => void
  setPinned: (on: boolean) => void
  isPinned: () => boolean
  resizeBy: (dx: number, dy: number) => void
  /** 保存ダイアログを出して srcPath を書き出す */
  saveImageAs: (srcPath: string, defaultName: string) => Promise<'saved' | 'canceled' | 'failed'>
}

/** 保存ダイアログの既定名。`konai-clipper-YYYYMMDD-HHMMSS.png`（作成日時のローカル時刻） */
function imageFileName(createdAt: number): string {
  const d = new Date(createdAt)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `konai-clipper-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`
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
    counts: (tab: 'history' | 'snippets'): CategoryCounts => repo.countByCategory(tab === 'snippets' ? 'snippets' : 'history'),
    updateUi(patch: UiPatch): void {
      const clean: UiPatch = {}
      const p = (patch ?? {}) as Record<string, unknown>
      if (typeof p.sidebarOpen === 'boolean') clean.sidebarOpen = p.sidebarOpen
      if (typeof p.infoOpen === 'boolean') clean.infoOpen = p.infoOpen
      if (Object.keys(clean).length > 0) deps.updateSettings(clean)
    },
    delete: (id: number): void => repo.softDelete(id),
    restore: (id: number): void => repo.restore(id),
    hide: (): void => deps.hideWindow(),
    setPinned(on: unknown): boolean {
      deps.setPinned(on === true)
      return deps.isPinned()
    },
    isPinned: (): boolean => deps.isPinned(),
    resizeBy(dx: unknown, dy: unknown): void {
      if (typeof dx !== 'number' || typeof dy !== 'number' || !Number.isFinite(dx) || !Number.isFinite(dy)) return
      deps.resizeBy(dx, dy)
    },
    getSettings: (): Settings => deps.getSettings(),
    async saveImage(id: number): Promise<{ ok: boolean; canceled?: boolean }> {
      const item = repo.get(id)
      if (!item || item.kind !== 'image' || !item.imagePath) return { ok: false }
      const result = await deps.saveImageAs(item.imagePath, imageFileName(item.createdAt))
      if (result === 'saved') return { ok: true }
      return result === 'canceled' ? { ok: false, canceled: true } : { ok: false }
    }
  }
}

export function registerIpc(deps: IpcDeps): void {
  const h = createHandlers(deps)
  ipcMain.handle('items:search', (_e, q: SearchQuery) => h.search(q))
  ipcMain.handle('items:copy', (_e, id: number) => h.copy(id))
  ipcMain.handle('items:copyText', (_e, text: unknown) => h.copyText(typeof text === 'string' ? text : ''))
  ipcMain.handle('items:delete', (_e, id: number) => h.delete(id))
  ipcMain.handle('items:restore', (_e, id: number) => h.restore(id))
  ipcMain.handle('items:counts', (_e, tab: 'history' | 'snippets') => h.counts(tab))
  ipcMain.handle('settings:updateUi', (_e, patch: UiPatch) => h.updateUi(patch))
  ipcMain.handle('window:hide', () => h.hide())
  ipcMain.handle('window:setPinned', (_e, on: unknown) => h.setPinned(on))
  ipcMain.handle('window:isPinned', () => h.isPinned())
  ipcMain.handle('window:resizeBy', (_e, dx: unknown, dy: unknown) => h.resizeBy(dx, dy))
  ipcMain.handle('settings:get', () => h.getSettings())
  ipcMain.handle('items:saveImage', (_e, id: number) => h.saveImage(id))
}
