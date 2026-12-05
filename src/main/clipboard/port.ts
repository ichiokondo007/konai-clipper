export interface ClipboardPort {
  /** Types of the current clipboard, normalized: real MIME types as-is; raw OS formats as `raw:<name>`
   *  (from `electron application/osclipboard;format="<name>"`). Other internal pseudo types dropped. */
  types(): Promise<string[]>
  /** Text for a type (`text/plain`, `text/html`, `text/rtf`, `text/uri-list`, `raw:<name>` …), null if absent */
  getText(type: string): Promise<string | null>
  /** Bytes for a type (`image/png`, `raw:<name>` …), null if absent */
  getBytes(type: string): Promise<Buffer | null>
  /** Write one item atomically. Keys use the same naming as types(). */
  write(entries: Record<string, string | Buffer>): Promise<void>
  /** Capture one read of the clipboard and serve types/getText/getBytes from it (write still goes to the real clipboard).
   *  Lets a poller read the OS clipboard once per tick instead of once per call. */
  freeze?(): Promise<ClipboardPort>
}

const RAW_PREFIX = 'raw:'
const ELECTRON_RAW_RE = /^electron application\/osclipboard;format="(.*)"$/
// X11 protocol targets Electron reports as raw formats; they are not clipboard content.
const X11_PROTOCOL_TARGETS = new Set(['TARGETS', 'MULTIPLE', 'TIMESTAMP', 'SAVE_TARGETS'])

/** Electron ClipboardItem type → ClipboardPort type; null for types that must be hidden. */
export function fromElectronType(type: string): string | null {
  const raw = ELECTRON_RAW_RE.exec(type)
  if (raw) return X11_PROTOCOL_TARGETS.has(raw[1]) ? null : RAW_PREFIX + raw[1]
  if (type.startsWith('electron ')) return null
  return type
}

/** ClipboardPort type → Electron ClipboardItem type. */
export function toElectronType(type: string): string {
  return type.startsWith(RAW_PREFIX)
    ? `electron application/osclipboard;format="${type.slice(RAW_PREFIX.length)}"`
    : type
}

export function electronClipboardPort(cb: Electron.Clipboard, ClipboardItemCtor: typeof Electron.ClipboardItem): ClipboardPort {
  const build = (readItems: () => Promise<Electron.ClipboardItem[]>): ClipboardPort => {
    const find = async (type: string): Promise<Blob | null> => {
      const wanted = toElectronType(type)
      for (const item of await readItems()) {
        if (item.types.includes(wanted)) return (await item.getType(wanted)) as Blob
      }
      return null
    }
    return {
      async types() {
        const out = new Set<string>()
        for (const item of await readItems()) {
          for (const t of item.types) {
            const n = fromElectronType(t)
            if (n !== null) out.add(n)
          }
        }
        return [...out]
      },
      async getText(type) {
        return (await find(type))?.text() ?? null
      },
      async getBytes(type) {
        const blob = await find(type)
        return blob ? Buffer.from(await blob.arrayBuffer()) : null
      },
      async write(entries) {
        const data: Record<string, string | Blob> = {}
        for (const [type, value] of Object.entries(entries)) {
          const key = toElectronType(type)
          data[key] = typeof value === 'string' ? value : new Blob([new Uint8Array(value)], { type: key })
        }
        await cb.write([new ClipboardItemCtor(data)])
      },
      async freeze() {
        const items = await readItems()
        return build(async () => items)
      }
    }
  }
  return build(() => cb.read())
}
