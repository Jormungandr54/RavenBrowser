import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, normalize, sep } from 'node:path'
import { inflateRawSync } from 'node:zlib'

/**
 * Minimal ZIP extractor (stored + deflate entries), enough for Chrome
 * extension packages. Rejects entries that would escape the target folder.
 */
export function extractZip(zip: Buffer, target: string): void {
  // End of central directory record: search backwards for its signature.
  let eocd = -1
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Not a valid extension package (no ZIP directory).')

  const count = zip.readUInt16LE(eocd + 10)
  let p = zip.readUInt32LE(eocd + 16)
  const root = normalize(target) + sep

  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('Corrupt extension package.')
    const method = zip.readUInt16LE(p + 10)
    const compressedSize = zip.readUInt32LE(p + 20)
    const nameLen = zip.readUInt16LE(p + 28)
    const extraLen = zip.readUInt16LE(p + 30)
    const commentLen = zip.readUInt16LE(p + 32)
    const localOffset = zip.readUInt32LE(p + 42)
    const name = zip.toString('utf8', p + 46, p + 46 + nameLen)
    p += 46 + nameLen + extraLen + commentLen

    if (name.endsWith('/')) continue
    const out = normalize(join(target, name))
    if (isAbsolute(name) || !out.startsWith(root)) throw new Error(`Unsafe path in package: ${name}`)

    const localNameLen = zip.readUInt16LE(localOffset + 26)
    const localExtraLen = zip.readUInt16LE(localOffset + 28)
    const start = localOffset + 30 + localNameLen + localExtraLen
    const data = zip.subarray(start, start + compressedSize)

    let content: Buffer
    if (method === 0) content = Buffer.from(data)
    else if (method === 8) content = inflateRawSync(data)
    else throw new Error(`Unsupported compression in package (${method}).`)

    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, content)
  }
}

/** Strip the CRX header (v2 or v3) and return the ZIP inside. */
export function crxToZip(crx: Buffer): Buffer {
  if (crx.toString('latin1', 0, 4) !== 'Cr24') {
    // Some servers hand out the plain zip.
    if (crx.readUInt32LE(0) === 0x04034b50) return crx
    throw new Error('Not a Chrome extension package.')
  }
  const version = crx.readUInt32LE(4)
  if (version === 3) return crx.subarray(12 + crx.readUInt32LE(8))
  if (version === 2) return crx.subarray(16 + crx.readUInt32LE(8) + crx.readUInt32LE(12))
  throw new Error(`Unknown extension package version ${version}.`)
}
