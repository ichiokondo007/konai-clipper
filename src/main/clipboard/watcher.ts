import { createHash } from 'node:crypto'
import type { NewItem, ItemRepository } from '../items/repository'
import { isSecret } from './snapshot'
import type { ClipboardPort } from './port'

export interface WatcherDeps {
  port: ClipboardPort
  repo: ItemRepository
  /** Reads the current clipboard (already frozen to a single OS read) into an item.
   *  `imageSignature` is the watcher's memoized signature function: use it instead of the raw one so the image is not decoded again. */
  read: (port: ClipboardPort, imageSignature: (png: Buffer) => string) => Promise<NewItem | null>
  /** Pixel-based identity of a PNG (raw bytes can differ between reads of the same clipboard content) */
  imageSignature: (png: Buffer) => string
  onChange: () => void
  isPaused: () => boolean
  now?: () => number
  /** Minimum gap between image byte re-fetches while the cheap key is unchanged */
  imageRecheckMs?: number
  /** How long expectSelfWrite stays armed (default 2000) */
  selfWriteTtlMs?: number
  log?: (msg: string, err: unknown) => void
}

/** Re-fetch gap = max(imageRecheckMs, fetch duration x this), so re-reading a huge image costs about 5% of a core */
const RECHECK_FETCH_FACTOR = 20
const MAX_RECHECK_MS = 30_000

const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

/** Result of imageSignature for one distinct byte sequence (a failure is remembered so it is not retried). */
interface SigEntry { bytesHash: string; sig?: string; err?: unknown }

export class ClipboardWatcher {
  private sigCache: SigEntry | null = null
  private key: string | null = null
  private imageHash: string | null = null
  private imageCheckedAt = 0
  /** Gap before the next image re-fetch: grows with how long the last fetch took (a 5000x5000 PNG takes ~0.5s to read) */
  private imageGapMs = 0
  private selfWrite: { until: number; hash?: string } | null = null
  private failedKey: string | null = null
  private running = false
  private timer: ReturnType<typeof setInterval> | null = null
  private readonly now: () => number
  private readonly recheckMs: number
  private readonly selfWriteTtlMs: number
  private readonly log: (msg: string, err: unknown) => void

  constructor(private readonly deps: WatcherDeps) {
    this.now = deps.now ?? Date.now
    this.recheckMs = deps.imageRecheckMs ?? 1500
    this.imageGapMs = this.recheckMs
    this.selfWriteTtlMs = deps.selfWriteTtlMs ?? 2000
    this.log = deps.log ?? ((m, e) => console.error(m, e))
  }

  /** imageSignature (a full decode) runs once per distinct byte sequence; re-checks of identical bytes cost one sha256. */
  private signatureOf(bytes: Buffer): SigEntry {
    const bytesHash = sha256(bytes)
    if (this.sigCache?.bytesHash === bytesHash) return this.sigCache
    let entry: SigEntry
    try {
      entry = { bytesHash, sig: this.deps.imageSignature(bytes) }
    } catch (err) {
      entry = { bytesHash, err }
      this.log('image signature failed', err) // once per distinct bytes: the entry is cached
    }
    return (this.sigCache = entry)
  }

  private readonly memoSignature = (png: Buffer): string => {
    const e = this.signatureOf(png)
    if (e.err !== undefined) throw e.err
    return e.sig!
  }

  /** Call right before writing to the clipboard ourselves. The next change within `selfWriteTtlMs` is not recorded;
   *  with `contentHash` only a change whose content has that hash is skipped, so an unchanged clipboard cannot swallow a later real copy. */
  expectSelfWrite(contentHash?: string): void {
    this.selfWrite = { until: this.now() + this.selfWriteTtlMs, hash: contentHash }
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
    let undecodable = false
    if (hasImage && (changed || this.now() - this.imageCheckedAt >= this.imageGapMs)) {
      const fetchStart = this.now()
      const bytes = await port.getBytes('image/png')
      const entry = bytes ? this.signatureOf(bytes) : null
      undecodable = entry?.err !== undefined
      hash = entry && !undecodable ? entry.sig! : null
      this.imageCheckedAt = this.now()
      this.imageGapMs = Math.min(Math.max(this.recheckMs, (this.imageCheckedAt - fetchStart) * RECHECK_FETCH_FACTOR), MAX_RECHECK_MS)
      if (!changed && hash !== this.imageHash) changed = true
    }
    if (!hasImage) hash = null
    if (!changed) return

    const commit = (): void => {
      this.key = key
      this.imageHash = hash
      this.failedKey = null
    }
    if (baseline || undecodable) return commit() // an image we cannot decode is skipped, not retried every tick
    if (this.deps.isPaused() || (await isSecret(types, port))) return commit()
    let self = this.selfWrite
    if (self && this.now() > self.until) self = this.selfWrite = null
    if (self && self.hash === undefined) {
      this.selfWrite = null
      return commit()
    }
    let item: NewItem | null
    try {
      item = await this.deps.read(port, this.memoSignature)
    } catch (err) {
      // retry once on the next tick (key stays uncommitted); give up and log after the second failure
      if (this.failedKey !== key) {
        this.failedKey = key
        return
      }
      commit()
      throw err
    }
    commit()
    if (self) {
      this.selfWrite = null
      if (item?.contentHash === self.hash) return
    }
    if (!item) return
    this.deps.repo.upsert(item)
    this.deps.onChange()
  }
}
