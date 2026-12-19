import { deflateSync, crc32 } from 'node:zlib'
import type { ClipboardPort } from '../../src/main/clipboard/port'

export function fakePort(data: Record<string, string | Buffer>): ClipboardPort & { writes: Record<string, string | Buffer>[]; calls: string[] } {
  const writes: Record<string, string | Buffer>[] = []
  const calls: string[] = []
  return {
    writes,
    calls,
    types: async () => Object.keys(data),
    getText: async (t) => {
      calls.push(`getText:${t}`)
      const v = data[t]
      return v === undefined ? null : v.toString('utf8')
    },
    getBytes: async (t) => {
      calls.push(`getBytes:${t}`)
      const v = data[t]
      return v === undefined ? null : Buffer.from(v)
    },
    write: async (e) => void writes.push(e)
  }
}

const chunk = (type: string, body: Buffer): Buffer => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(body.length)
  const td = Buffer.concat([Buffer.from(type), body])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

/** A valid solid-colour RGB PNG */
export function makePng(width: number, height: number): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x7f)])
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}
