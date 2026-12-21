import { contextBridge, ipcRenderer } from 'electron'
import type { ClipperApi } from '@shared/types'
import { fileUrl } from '@shared/fileUrl'

function subscribe<A extends unknown[]>(channel: string, cb: (...args: A) => void): () => void {
  const listener = (_e: unknown, ...args: unknown[]): void => cb(...(args as A))
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const api: ClipperApi = {
  search: (q) => ipcRenderer.invoke('items:search', q),
  copyItem: (id) => ipcRenderer.invoke('items:copy', id),
  copyText: (text) => ipcRenderer.invoke('items:copyText', text),
  deleteItem: (id) => ipcRenderer.invoke('items:delete', id),
  restoreItem: (id) => ipcRenderer.invoke('items:restore', id),
  countByCategory: (tab) => ipcRenderer.invoke('items:counts', tab),
  updateUi: (patch) => ipcRenderer.invoke('settings:updateUi', patch),
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  setPinned: (on) => ipcRenderer.invoke('window:setPinned', on),
  isPinned: () => ipcRenderer.invoke('window:isPinned'),
  resizeBy: (dx, dy) => ipcRenderer.invoke('window:resizeBy', dx, dy),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  hotkeyStatus: () => ipcRenderer.invoke('hotkey:status'),
  setHotkey: (mode, accelerator) => ipcRenderer.invoke('hotkey:set', { mode, accelerator }),
  resetHotkey: () => ipcRenderer.invoke('hotkey:reset'),
  setRecording: (on) => ipcRenderer.invoke('hotkey:recording', on),
  updateSettings: (p) => ipcRenderer.invoke('settings:update', p),
  retentionPreview: (maxItems, maxDays) => ipcRenderer.invoke('history:retentionPreview', { maxItems, maxDays }),
  clearPreview: (keyword) => ipcRenderer.invoke('history:clearPreview', keyword),
  clearHistory: (keyword) => ipcRenderer.invoke('history:clear', keyword),
  restoreMany: (ids) => ipcRenderer.invoke('items:restoreMany', ids),
  historyCount: () => ipcRenderer.invoke('history:count'),
  saveImage: (id) => ipcRenderer.invoke('items:saveImage', id),
  setItemPinned: (id, on) => ipcRenderer.invoke('items:setPinned', id, on),
  makeSnippet: (id, folderId) => ipcRenderer.invoke('items:makeSnippet', id, folderId),
  undoSnippet: (u) => ipcRenderer.invoke('items:undoSnippet', u),
  unsnippet: (id) => ipcRenderer.invoke('items:unsnippet', id),
  moveToFolder: (id, folderId) => ipcRenderer.invoke('items:moveToFolder', id, folderId),
  listFolders: () => ipcRenderer.invoke('folders:list'),
  folderCounts: () => ipcRenderer.invoke('folders:counts'),
  createFolder: (name, parentId) => ipcRenderer.invoke('folders:create', name, parentId),
  renameFolder: (id, name) => ipcRenderer.invoke('folders:rename', id, name),
  deleteFolder: (id) => ipcRenderer.invoke('folders:delete', id),
  fileUrl,
  onItemsChanged: (cb) => subscribe('items:changed', cb),
  onShown: (cb) => subscribe('window:shown', cb),
  onThemeChanged: (cb) => subscribe<['dark' | 'light']>('theme:changed', cb),
  onSettingsChanged: (cb) => subscribe('settings:changed', cb),
  onOpenSettings: (cb) => subscribe('settings:open', cb)
}

contextBridge.exposeInMainWorld('clipper', api)
