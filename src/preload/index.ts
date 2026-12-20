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
  saveImage: (id) => ipcRenderer.invoke('items:saveImage', id),
  fileUrl,
  onItemsChanged: (cb) => subscribe('items:changed', cb),
  onShown: (cb) => subscribe('window:shown', cb),
  onThemeChanged: (cb) => subscribe<['dark' | 'light']>('theme:changed', cb)
}

contextBridge.exposeInMainWorld('clipper', api)
