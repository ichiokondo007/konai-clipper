import { ipcMain } from 'electron'
import type { ClearPreview, HotkeySetResult, HotkeyStatus, SettingsPatch, CategoryCounts, CopyResult, Folder, FolderCounts, FolderResult, Item, SearchQuery, Settings, SnippetUndo, UiPatch } from '@shared/types'
import type { ClipboardWatcher } from './clipboard/watcher'
import { textItem } from './clipboard/snapshot'
import type { FolderRepository } from './items/folders'
import type { HotkeyManager } from './hotkey/manager'
import type { ItemRepository } from './items/repository'
import { clampLimit, LIMITS } from './settings'

/** Upper bound for text pushed from the renderer (characters). */
export const MAX_COPY_TEXT = 5_000_000

export interface IpcDeps {
  repo: Pick<ItemRepository, 'search' | 'countByCategory' | 'upsert' | 'get' | 'markUsed' | 'softDelete' | 'restore' | 'setPinned' | 'makeSnippet' | 'undoSnippet' | 'unsnippet' | 'moveToFolder' | 'clearPreview' | 'clearHistory' | 'restoreMany' | 'historyCount'>
  folders: Pick<FolderRepository, 'list' | 'create' | 'rename' | 'remove' | 'counts'>
  watcher: Pick<ClipboardWatcher, 'expectSelfWrite'>
  hotkeys: Pick<HotkeyManager, 'status' | 'set' | 'reset' | 'setRecording'>
  /** HotkeyManager.start() の完了。hotkey:* はこれを待ってから答える（起動中に GNOME を native と答えないため） */
  hotkeysReady: Promise<void>
  /** 上限（件数・日数）で今すぐ消える件数 */
  retentionPreview: (maxItems: number, maxDays: number) => number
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

const isId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0
const MAX_KEYWORD = 500
/** clearHistory('') が一度に消せる最大件数 = 件数上限の最大。取り消しで全部戻せるようにする */
const MAX_IDS = LIMITS.maxItems[1]
const MAX_ACCELERATOR = 100
const THEMES = ['system', 'dark', 'light']
const HOTKEY_MODES = ['double-shift', 'accelerator']

const keywordOf = (v: unknown): string => (typeof v === 'string' ? v.slice(0, MAX_KEYWORD) : '')
const isIdOrNull = (v: unknown): v is number | null => v === null || isId(v)

export function createHandlers(deps: IpcDeps) {
  const { repo, folders, watcher } = deps
  return {
    search(q: SearchQuery): Item[] {
      const { folder, ...rest } = q
      return repo.search(isId(folder) || folder === 'none' ? { ...rest, folder } : rest)
    },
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
    setItemPinned(id: unknown, on: unknown): void {
      if (!isId(id) || typeof on !== 'boolean') return
      repo.setPinned(id, on)
      deps.notifyChanged()
    },
    makeSnippet(id: unknown, folderId: unknown): SnippetUndo | null {
      if (!isId(id) || !isIdOrNull(folderId)) return null
      const undo = repo.makeSnippet(id, folderId)
      if (undo) deps.notifyChanged()
      return undo
    },
    undoSnippet(u: unknown): void {
      const v = (u ?? {}) as Record<string, unknown>
      if (!isId(v.id) || typeof v.wasPinned !== 'boolean' || typeof v.lastUsedAt !== 'number' || !Number.isFinite(v.lastUsedAt)) return
      repo.undoSnippet({ id: v.id, wasPinned: v.wasPinned, lastUsedAt: v.lastUsedAt })
      deps.notifyChanged()
    },
    unsnippet(id: unknown): void {
      if (!isId(id)) return
      repo.unsnippet(id)
      deps.notifyChanged()
    },
    moveToFolder(id: unknown, folderId: unknown): boolean {
      if (!isId(id) || !isIdOrNull(folderId)) return false
      const moved = repo.moveToFolder(id, folderId)
      if (moved) deps.notifyChanged()
      return moved
    },
    listFolders: (): Folder[] => folders.list(),
    folderCounts: (): FolderCounts => folders.counts(),
    createFolder(name: unknown, parentId: unknown): FolderResult {
      if (typeof name !== 'string' || !isIdOrNull(parentId)) return { ok: false, reason: 'invalid' }
      const r = folders.create(name, parentId)
      if (r.ok) deps.notifyChanged()
      return r
    },
    renameFolder(id: unknown, name: unknown): FolderResult {
      if (!isId(id) || typeof name !== 'string') return { ok: false, reason: 'invalid' }
      const r = folders.rename(id, name)
      if (r.ok) deps.notifyChanged()
      return r
    },
    deleteFolder(id: unknown): number {
      if (!isId(id)) return 0
      const n = folders.remove(id)
      deps.notifyChanged()
      return n
    },
    async hotkeyStatus(): Promise<HotkeyStatus> {
      await deps.hotkeysReady
      return deps.hotkeys.status()
    },
    async setHotkey(req: unknown): Promise<HotkeySetResult> {
      const r = (req ?? {}) as Record<string, unknown>
      const mode = r.mode
      const accel = r.accelerator
      if (typeof mode !== 'string' || !HOTKEY_MODES.includes(mode)) return { ok: false, reason: 'invalid' }
      if (accel !== undefined && (typeof accel !== 'string' || accel.length > MAX_ACCELERATOR)) return { ok: false, reason: 'invalid' }
      await deps.hotkeysReady
      return deps.hotkeys.set(mode as 'double-shift' | 'accelerator', accel as string | undefined)
    },
    async resetHotkey(): Promise<HotkeySetResult> {
      await deps.hotkeysReady
      return deps.hotkeys.reset()
    },
    setRecording: (on: unknown): void => deps.hotkeys.setRecording(on === true),
    updateSettings(patch: unknown): Settings {
      const p = (patch ?? {}) as Record<string, unknown>
      const clean: SettingsPatch = {}
      if (typeof p.theme === 'string' && THEMES.includes(p.theme)) clean.theme = p.theme as Settings['theme']
      if (typeof p.paused === 'boolean') clean.paused = p.paused
      if (typeof p.autostart === 'boolean') clean.autostart = p.autostart
      if (typeof p.hotkeyNoticeShown === 'boolean') clean.hotkeyNoticeShown = p.hotkeyNoticeShown
      if ('maxItems' in p) clean.maxItems = clampLimit('maxItems', p.maxItems)
      if ('maxDays' in p) clean.maxDays = clampLimit('maxDays', p.maxDays)
      if (Object.keys(clean).length > 0) deps.updateSettings(clean)
      return deps.getSettings()
    },
    retentionPreview(req: unknown): number {
      const r = (req ?? {}) as Record<string, unknown>
      return deps.retentionPreview(clampLimit('maxItems', r.maxItems), clampLimit('maxDays', r.maxDays))
    },
    clearPreview(keyword: unknown): ClearPreview {
      return repo.clearPreview(keywordOf(keyword))
    },
    clearHistory(keyword: unknown): number[] {
      if (typeof keyword !== 'string') return []
      const ids = repo.clearHistory(keywordOf(keyword))
      deps.notifyChanged()
      return ids
    },
    restoreMany(ids: unknown): void {
      if (!Array.isArray(ids)) return
      const list = ids.slice(0, MAX_IDS)
      if (!list.every(isId)) return
      repo.restoreMany(list)
      deps.notifyChanged()
    },
    historyCount: (): number => repo.historyCount(),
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
  ipcMain.handle('hotkey:status', () => h.hotkeyStatus())
  ipcMain.handle('hotkey:set', (_e, req: unknown) => h.setHotkey(req))
  ipcMain.handle('hotkey:reset', () => h.resetHotkey())
  ipcMain.handle('hotkey:recording', (_e, on: unknown) => h.setRecording(on))
  ipcMain.handle('settings:update', (_e, p: unknown) => h.updateSettings(p))
  ipcMain.handle('history:retentionPreview', (_e, req: unknown) => h.retentionPreview(req))
  ipcMain.handle('history:clearPreview', (_e, k: unknown) => h.clearPreview(k))
  ipcMain.handle('history:clear', (_e, k: unknown) => h.clearHistory(k))
  ipcMain.handle('history:count', () => h.historyCount())
  ipcMain.handle('items:restoreMany', (_e, ids: unknown) => h.restoreMany(ids))
  ipcMain.handle('items:saveImage', (_e, id: number) => h.saveImage(id))
  ipcMain.handle('items:setPinned', (_e, id: unknown, on: unknown) => h.setItemPinned(id, on))
  ipcMain.handle('items:makeSnippet', (_e, id: unknown, folderId: unknown) => h.makeSnippet(id, folderId))
  ipcMain.handle('items:undoSnippet', (_e, u: unknown) => h.undoSnippet(u))
  ipcMain.handle('items:unsnippet', (_e, id: unknown) => h.unsnippet(id))
  ipcMain.handle('items:moveToFolder', (_e, id: unknown, folderId: unknown) => h.moveToFolder(id, folderId))
  ipcMain.handle('folders:list', () => h.listFolders())
  ipcMain.handle('folders:counts', () => h.folderCounts())
  ipcMain.handle('folders:create', (_e, name: unknown, parentId: unknown) => h.createFolder(name, parentId))
  ipcMain.handle('folders:rename', (_e, id: unknown, name: unknown) => h.renameFolder(id, name))
  ipcMain.handle('folders:delete', (_e, id: unknown) => h.deleteFolder(id))
}
