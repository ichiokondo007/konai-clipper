export type ItemKind = 'text' | 'code' | 'url' | 'color' | 'image' | 'file'

export type Category = 'text' | 'cli' | 'url' | 'notion' | 'file' | 'folder' | 'image' | 'other'
export const CATEGORIES: readonly Category[] = ['text', 'cli', 'url', 'notion', 'file', 'folder', 'image', 'other']
export type CategoryCounts = Record<Category | 'all', number>

export interface Item {
  id: number
  kind: ItemKind
  category: Category            // 表示用の種別。保存時に決まる
  title: string                 // 表示用 1 行
  text: string | null           // プレーンテキスト（text/code/url/color）
  html: string | null
  rtf: string | null
  lang: string | null           // code のときの言語（highlight.js の名前）、不明なら null
  imagePath: string | null      // image の原寸
  thumbPath: string | null      // image / 画像ファイルのサムネイル
  width: number | null
  height: number | null
  filePaths: string[] | null    // file のとき
  filesMissing: boolean         // file のとき、1 つでも存在しなければ true（読み出し時に計算）
  contentHash: string
  createdAt: number             // epoch ms
  lastUsedAt: number            // epoch ms。並び順はこれの降順
  isSnippet: boolean
  isPinned: boolean
  folderId: number | null       // スニペットの区分。履歴・区分なしは null
}

export interface Folder { id: number; parentId: number | null; name: string }
export type FolderFilter = number | 'none'            // 区分の id（下の階層を含む）/ 区分なし
export interface FolderCounts { byFolder: Record<number, number>; none: number } // 直下のスニペット数（削除済みを除く）
export type FolderError = 'invalid' | 'duplicate' | 'depth' | 'missing'
export type FolderResult = { ok: true; folder: Folder } | { ok: false; reason: FolderError }
export interface SnippetUndo { id: number; wasPinned: boolean; lastUsedAt: number }

export interface SearchQuery { text: string; tab: 'history' | 'snippets'; limit: number; category?: Category; folder?: FolderFilter } // category 未指定 = すべて。folder は tab が 'snippets' のときだけ効く

export interface WindowBounds { x: number; y: number; width: number; height: number }

export type ThemeSetting = 'system' | 'dark' | 'light'
export interface Settings {
  theme: ThemeSetting                  // 既定 'system'
  hotkeyMode: 'double-shift' | 'accelerator'   // 既定 'double-shift'
  accelerator: string                  // 既定 'Control+Alt+V'
  maxItems: number                     // 既定 10000
  maxDays: number                      // 既定 90
  paused: boolean                      // 既定 false
  autostart: boolean                   // 既定 true
  windowBounds: WindowBounds | null    // 既定 null（保存された位置・サイズ）
  sidebarOpen: boolean                 // 既定 true
  infoOpen: boolean                    // 既定 true
  gnomeShortcutOffered: boolean        // 既定 false（GNOME に呼び出しキーを登録しようとしたか。消されても作り直さない）
  hotkeyNoticeShown: boolean           // 既定 false（呼び出しキーのお知らせを出したか）
}

export type SettingsPatch = Partial<Pick<Settings, 'theme' | 'paused' | 'autostart' | 'maxItems' | 'maxDays' | 'hotkeyNoticeShown'>>

export interface HotkeyStatus {
  env: 'native' | 'gnome' | 'manual'
  mode: 'double-shift' | 'accelerator'   // gnome / manual では常に 'accelerator'
  accelerator: string | null             // gnome で未登録なら null
  ok: boolean                            // 今そのキーで呼び出せる見込みか
  problem?: 'taken' | 'gnome-missing' | 'unavailable'
  command: string                        // manual 用。コピーして OS に登録する
}

export type HotkeySetResult =
  | { ok: true; status: HotkeyStatus }
  // with: 重なった相手の画面に出す名前（日本語名かカスタムの名前）。出せる名前が無いときは無い
  | { ok: false; reason: 'invalid' | 'conflict' | 'taken' | 'unavailable'; with?: string }

export interface ClearPreview { count: number; samples: string[] }

export type UiPatch = Partial<Pick<Settings, 'sidebarOpen' | 'infoOpen'>>

/** ok=false: 何も書き込めなかった（元ファイルが無い等）。ウィンドウは閉じず、並び順も変えない */
export interface CopyResult { ok: boolean; reason?: 'write' | 'invalid' } // write: 書き込めなかった / invalid: 入力が不正（空・大きすぎ）

export interface ClipperApi {
  search(q: SearchQuery): Promise<Item[]>
  copyItem(id: number): Promise<CopyResult>         // コピー → 先頭へ → ウィンドウを閉じる
  copyText(text: string): Promise<CopyResult>  // 変換結果をテキスト項目として保存 → コピー → ウィンドウを閉じる
  deleteItem(id: number): Promise<void>        // 論理削除
  restoreItem(id: number): Promise<void>       // 削除の取り消し
  countByCategory(tab: 'history' | 'snippets'): Promise<CategoryCounts>
  updateUi(patch: UiPatch): Promise<void>      // サイドバー・INFO の開閉を保存
  hideWindow(): Promise<void>
  setPinned(on: boolean): Promise<boolean>     // 固定表示の切り替え。設定後の値を返す（再起動でオフ）
  isPinned(): Promise<boolean>
  resizeBy(dx: number, dy: number): Promise<void> // サイズ変更グリップ。最小サイズで止まる
  getSettings(): Promise<Settings>
  hotkeyStatus(): Promise<HotkeyStatus>
  setHotkey(mode: Settings['hotkeyMode'], accelerator?: string): Promise<HotkeySetResult>
  resetHotkey(): Promise<HotkeySetResult>
  setRecording(on: boolean): Promise<void>           // キー記録中の保護（呼び出しキーでウィンドウを閉じない）
  updateSettings(p: SettingsPatch): Promise<Settings> // 検証・丸め後の値を返す
  retentionPreview(maxItems: number, maxDays: number): Promise<number> // 今すぐ消える件数
  clearPreview(keyword: string): Promise<ClearPreview>
  clearHistory(keyword: string): Promise<number[]>   // 論理削除した id
  restoreMany(ids: number[]): Promise<void>
  historyCount(): Promise<number>                    // ピン・スニペット以外の未削除の件数
  saveImage(id: number): Promise<{ ok: boolean; canceled?: boolean }> // 画像を名前を付けて保存。ウィンドウは閉じない
  setItemPinned(id: number, on: boolean): Promise<void>                       // 項目の ★（ウィンドウの固定表示 setPinned とは別）
  makeSnippet(id: number, folderId: number | null): Promise<SnippetUndo | null> // スニペットに登録（ピンは外れる）。失敗は null
  undoSnippet(u: SnippetUndo): Promise<void>                                  // 登録の取り消し
  unsnippet(id: number): Promise<void>                                        // スニペットから外す
  moveToFolder(id: number, folderId: number | null): Promise<boolean>         // スニペットの区分を変える
  listFolders(): Promise<Folder[]>
  folderCounts(): Promise<FolderCounts>
  createFolder(name: string, parentId: number | null): Promise<FolderResult>
  renameFolder(id: number, name: string): Promise<FolderResult>
  deleteFolder(id: number): Promise<number>                                   // 区分なしへ移ったスニペット数
  fileUrl(path: string): string                // 画像表示用 'clip-file://' URL
  onItemsChanged(cb: () => void): () => void   // 解除関数を返す
  onShown(cb: () => void): () => void          // ウィンドウ表示のたび（検索欄リセット用）
  onThemeChanged(cb: (t: 'dark' | 'light') => void): () => void
  onSettingsChanged(cb: (s: Settings) => void): () => void
  onOpenSettings(cb: () => void): () => void
}
