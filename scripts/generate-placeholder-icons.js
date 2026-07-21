// Generates the app/tray icons as plain PNG/ICO files, hand-encoded (no
// canvas/sharp/image-lib dependency, matches Phase A's approach). Originally
// Phase A wrote a flat solid-color square just to have something valid to
// load; Phase E replaced the drawing logic below with an actual glyph — a
// bold amber "T" with a cyan baseline accent, on the dark "phosphor CRT"
// background from `src/renderer/styles/tokens.css` (`--bg-void`, `--amber`,
// `--cyan`) — while keeping the same run command and output files so
// nothing else (tray.ts, electron-builder.yml) needed to change.
//
// Run with: node scripts/generate-placeholder-icons.js
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

function crc32(buf) {
  let c
  const table = crc32.table || (crc32.table = (() => {
    const t = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      c = n
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      }
      t[n] = c >>> 0
    }
    return t
  })())
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

/** Builds a PNG from a per-pixel callback `(x, y) => [r, g, b, a]`. */
function makePng(size, pixelAt) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

  const ihdrData = Buffer.alloc(13)
  ihdrData.writeUInt32BE(size, 0) // width
  ihdrData.writeUInt32BE(size, 4) // height
  ihdrData[8] = 8 // bit depth
  ihdrData[9] = 6 // color type RGBA
  ihdrData[10] = 0 // compression
  ihdrData[11] = 0 // filter
  ihdrData[12] = 0 // interlace
  const ihdr = chunk('IHDR', ihdrData)

  const rowLen = size * 4
  const raw = Buffer.alloc((rowLen + 1) * size)
  for (let y = 0; y < size; y++) {
    const rowStart = y * (rowLen + 1)
    raw[rowStart] = 0 // no filter
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixelAt(x, y)
      const px = rowStart + 1 + x * 4
      raw[px] = r
      raw[px + 1] = g
      raw[px + 2] = b
      raw[px + 3] = a
    }
  }
  const idat = chunk('IDAT', zlib.deflateSync(raw))
  const iend = chunk('IEND', Buffer.alloc(0))

  return Buffer.concat([sig, ihdr, idat, iend])
}

/** Wraps one or more same-format PNGs as a multi-resolution .ico (PNG-compressed entries, supported Vista+). */
function makeIco(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(images.length, 4)

  const entries = []
  const datas = []
  let offset = 6 + 16 * images.length
  for (const { size, png } of images) {
    const entry = Buffer.alloc(16)
    entry[0] = size >= 256 ? 0 : size // width
    entry[1] = size >= 256 ? 0 : size // height
    entry[2] = 0 // palette
    entry[3] = 0 // reserved
    entry.writeUInt16LE(1, 4) // color planes
    entry.writeUInt16LE(32, 6) // bits per pixel
    entry.writeUInt32LE(png.length, 8) // size of image data
    entry.writeUInt32LE(offset, 12) // offset
    entries.push(entry)
    datas.push(png)
    offset += png.length
  }

  return Buffer.concat([header, ...entries, ...datas])
}

// Palette from src/renderer/styles/tokens.css — keep the icon on-brand with
// the rest of the app rather than an arbitrary color.
const BG_VOID = [0x0b, 0x0d, 0x09, 255]
const AMBER = [0xff, 0xb4, 0x00, 255]
const CYAN = [0x4d, 0xd8, 0xe0, 255]

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 255].map(Math.round)
}

/**
 * Draws a bold "T" glyph (amber) on the app's dark void background, with a
 * short cyan baseline accent under the stem — a nod to the amber/cyan
 * functional color coding used throughout the UI (PriceCell badges etc.)
 * and to a blinking terminal cursor. Proportions are in fractions of `size`
 * so the glyph is redrawn crisp at every requested resolution rather than
 * being scaled down from one bitmap.
 */
function drawIcon(size) {
  // T bounding box.
  const barTop = 0.2, barBottom = 0.36
  const stemLeft = 0.42, stemRight = 0.58
  const glyphLeft = 0.18, glyphRight = 0.82
  const stemBottom = 0.72
  // Cyan baseline accent under the stem.
  const accentLeft = 0.32, accentRight = 0.68
  const accentTop = 0.78, accentBottom = 0.84
  // Thin amber border, inset, evokes the app's sharp-cornered instrument-panel look.
  const borderInset = Math.max(1, Math.round(size * 0.035))

  return (x, y) => {
    const fx = x / size
    const fy = y / size

    const inTopBar = fy >= barTop && fy < barBottom && fx >= glyphLeft && fx < glyphRight
    const inStem = fx >= stemLeft && fx < stemRight && fy >= barTop && fy < stemBottom
    if (inTopBar || inStem) return AMBER

    const inAccent = fx >= accentLeft && fx < accentRight && fy >= accentTop && fy < accentBottom
    if (inAccent && size >= 24) return CYAN

    const onBorder =
      size >= 48 && (x < borderInset || x >= size - borderInset || y < borderInset || y >= size - borderInset)
    if (onBorder) return mix(BG_VOID, AMBER, 0.5)

    return BG_VOID
  }
}

const resourcesDir = path.join(__dirname, '..', 'resources')
fs.mkdirSync(resourcesDir, { recursive: true })

const masterSize = 1024 // source for mac .icns / linux — electron-builder converts via app-builder
const icoSizes = [16, 32, 48, 256]

const masterPng = makePng(masterSize, drawIcon(masterSize))
const trayPng = makePng(32, drawIcon(32))
const icoImages = icoSizes.map((size) => ({ size, png: makePng(size, drawIcon(size)) }))

fs.writeFileSync(path.join(resourcesDir, 'icon.png'), masterPng)
fs.writeFileSync(path.join(resourcesDir, 'tray-icon.png'), trayPng)
fs.writeFileSync(path.join(resourcesDir, 'icon.ico'), makeIco(icoImages))

console.log('Wrote branded icons to', resourcesDir)
