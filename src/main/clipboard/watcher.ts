import { createHash } from 'node:crypto'
import type { NewItem, ItemRepository } from '../items/repository'
import { isSecret } from './snapshot'
import type { ClipboardPort } from './port'

export interface WatcherDeps {
  port: ClipboardPort
  repo: ItemRepository
  /** Reads the current clipboard (already frozen to a single OS read) into an item */
  read: (port: ClipboardPort) => Promise<NewItem | null>
  onChange: () => void
  isPaused: () => boolean
  now?: () => number
  /** Minimum gap between image byte re-fetches while the cheap key is unchanged */
  imageRecheckMs?: number
  log?: (msg: string, err: unknown) => void
}

const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')

export class ClipboardWatcher {
  private key: string | null = null
  private imageHash: string | null = null
  private imageCheckedAt = 0
  private selfWrite = false
  private running = false
  private timer: ReturnType<typeof setInterval> | null = null
  private readonly now: () => number
  private readonly recheckMs: number
  private readonly log: (msg: string, err: unknown) => void

  constructor(private readonly deps: WatcherDeps) {
    this.now = deps.now ?? Date.now
    this.recheckMs = deps.imageRecheckMs ?? 1500
    this.log = deps.log ?? ((m, e) => console.error(m, e))
  }

  expectSelfWrite(): void {
    this.selfWrite = true
  }

  start(intervalMs = 400): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.tick(), intervalMs)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** One poll. Never rejects: failures are logged and the next tick tries again. */
  async tick(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      await this.poll()
    } catch (err) {
      this.log('clipboard poll failed', err)
    } finally {
      this.running = false
    }
  }

  private async poll(): Promise<void> {
    const port = (await this.deps.port.freeze?.()) ?? this.deps.port
    const types = await port.types()
    const text = types.includes('text/plain') ? await port.getText('text/plain') : null
    const uris = types.includes('text/uri-list') ? await port.getText('text/uri-list') : null
    const key = JSON.stringify([types, text, uris])
    const hasImage = types.includes('image/png')

    const baseline = this.key === null
    let changed = key !== this.key
    let hash: string | null = this.imageHash
    if (hasImage && (changed || this.now() - this.imageCheckedAt >= this.recheckMs)) {
      const bytes = await port.getBytes('image/png')
      hash = bytes ? sha(bytes) : null
      this.imageCheckedAt = this.now()
      if (!changed && hash !== this.imageHash) changed = true
    }
    if (!hasImage) hash = null
    if (!changed) return

    // remember the new state first so a failing read is not retried (and logged) every tick
    this.key = key
    this.imageHash = hash
    if (baseline) return
    if (this.deps.isPaused()) return
    if (await isSecret(types, port)) return
    if (this.selfWrite) {
      this.selfWrite = false
      return
    }
    const item = await this.deps.read(port)
    if (!item) return
    this.deps.repo.upsert(item)
    this.deps.onChange()
  }
}
