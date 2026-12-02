import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, normalize, sep } from 'node:path'
import { inflateRawSync } from 'node:zlib'

/** Real extensions are far below these; they stop a crafted package from filling the disk or memory. */
const MAX_ENTRIES = 5_000
const MAX_FILE_BYTES = 64 * 1024 * 1024
const MAX_TOTAL_BYTES = 256 * 1024 * 1024

/**
 * Minimal ZIP extractor (stored + deflate entries), enough for Chrome
 * extension packages. Rejects entries that would escape the target folder,
 * and packages that are oversized or malformed (zip bombs).
 */
export function extractZip(zip: Buffer, target: string): void {
  try {
    extract(zip, target)
  } catch (err) {
    // Out-of-range reads and over-limit inflation surface as RangeError.
    if (err instanceof RangeError) throw new Error('The extension package is corrupt or too large.')
    throw err
  }
}

function extract(zip: Buffer, target: string): void {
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
  if (count > MAX_ENTRIES) throw new Error('The extension package has too many files.')
  let p = zip.readUInt32LE(eocd + 16)
  const root = normalize(target) + sep
  let total = 0

  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('Corrupt extension package.')
    const method = zip.readUInt16LE(p + 10)
    const compressedSize = zip.readUInt32LE(p + 20)
    const declaredSize = zip.readUInt32LE(p + 24)
    if (declaredSize > MAX_FILE_BYTES) throw new Error('A file in the extension package is too large.')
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
    if (start + compressedSize > zip.length) throw new Error('Corrupt extension package.')
    const data = zip.subarray(start, start + compressedSize)

    let content: Buffer
    if (method === 0) content = Buffer.from(data)
    // maxOutputLength stops a small file that inflates to gigabytes (the declared size can lie).
    else if (method === 8) content = inflateRawSync(data, { maxOutputLength: MAX_FILE_BYTES })
    else throw new Error(`Unsupported compression in package (${method}).`)
    total += content.length
    if (total > MAX_TOTAL_BYTES) throw new Error('The extension package is too large once unpacked.')

    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, content)
  }
}
