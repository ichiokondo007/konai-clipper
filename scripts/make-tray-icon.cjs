// Generates resources/tray-{16,32}.png and build/icon.png (512px, accent purple on transparent). Run: node scripts/make-tray-icon.cjs
const { deflateSync } = require('node:zlib')
const { writeFileSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')

function crc32(buf) {
  let c, crc = ~0
  for (let i = 0; i < buf.length; i++) {
    c = (crc ^ buf[i]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return ~crc >>> 0
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, inside, rgb = [0xe6, 0xe6, 0xee], ss = 1) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const o = y * (size * 4 + 1) + 1 + x * 4
      let hit = 0 // ss x ss supersampling for smooth edges
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) if (inside((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size)) hit++
      if (hit) raw.set([...rgb, Math.round((255 * hit) / (ss * ss))], o)
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
// Clipboard: outlined board, filled clip on top, two text lines.
const glyph = (u, v) => {
  const board = u >= 0.18 && u <= 0.82 && v >= 0.14 && v <= 0.92
  const hole = u >= 0.27 && u <= 0.73 && v >= 0.23 && v <= 0.83
  const clip = u >= 0.34 && u <= 0.66 && v >= 0.05 && v <= 0.27
  const line = u >= 0.36 && u <= 0.64 && ((v >= 0.42 && v <= 0.5) || (v >= 0.6 && v <= 0.68))
  return clip || line || (board && !hole)
}
for (const s of [16, 32]) writeFileSync(join(__dirname, '..', 'resources', `tray-${s}.png`), png(s, glyph))
mkdirSync(join(__dirname, '..', 'build'), { recursive: true })
writeFileSync(join(__dirname, '..', 'build', 'icon.png'), png(512, glyph, [0x8b, 0x7c, 0xf6], 3))
