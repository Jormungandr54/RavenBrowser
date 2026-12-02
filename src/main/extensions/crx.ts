import { createHash, createPublicKey, verify } from 'node:crypto'

/**
 * Checks a Chrome extension package (.crx) the way Chrome does: the package must
 * be signed by the key whose hash is the extension's id. Downloading over HTTPS
 * from Google already protects the transfer; this also proves the package is the
 * one published under that id and wasn't swapped or altered on the way.
 */

const ALPHABET = 'abcdefghijklmnop'

/** "a"-"p" id (32 letters) -> its 16 bytes. */
export function idToBytes(id: string): Buffer {
  const out = Buffer.alloc(16)
  for (let i = 0; i < 16; i++) out[i] = (ALPHABET.indexOf(id[2 * i]) << 4) | ALPHABET.indexOf(id[2 * i + 1])
  return out
}

/** First 16 bytes of the SHA-256 of a public key -> the 32-letter extension id. */
export function keyToId(publicKeyDer: Buffer): string {
  const hash = createHash('sha256').update(publicKeyDer).digest().subarray(0, 16)
  return [...hash].map((b) => ALPHABET[b >> 4] + ALPHABET[b & 15]).join('')
}

// ---- a tiny protobuf reader: enough for the CRX3 header (length-delimited fields only matter)

function readVarint(buf: Buffer, pos: number): [number, number] {
  let value = 0
  for (let shift = 0; shift <= 35; shift += 7) {
    if (pos >= buf.length) throw new Error('Corrupt extension package (header).')
    const byte = buf[pos++]
    value += (byte & 0x7f) * 2 ** shift
    if (!(byte & 0x80)) return [value, pos]
  }
  throw new Error('Corrupt extension package (header).')
}

function* fields(buf: Buffer): Generator<{ field: number; bytes?: Buffer }> {
  let pos = 0
  while (pos < buf.length) {
    let key: number
    ;[key, pos] = readVarint(buf, pos)
    const field = Math.floor(key / 8)
    const wire = key % 8
    if (wire === 2) {
      let len: number
      ;[len, pos] = readVarint(buf, pos)
      if (pos + len > buf.length) throw new Error('Corrupt extension package (header).')
      yield { field, bytes: buf.subarray(pos, pos + len) }
      pos += len
    } else if (wire === 0) {
      ;[, pos] = readVarint(buf, pos)
    } else if (wire === 1) pos += 8
    else if (wire === 5) pos += 4
    else throw new Error('Corrupt extension package (header).')
  }
}

const u32le = (n: number): Buffer => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n)
  return b
}

function keyProof(bytes: Buffer): { publicKey: Buffer; signature: Buffer } | undefined {
  let publicKey: Buffer | undefined
  let signature: Buffer | undefined
  for (const f of fields(bytes)) {
    if (f.field === 1) publicKey = f.bytes
    if (f.field === 2) signature = f.bytes
  }
  return publicKey && signature ? { publicKey, signature } : undefined
}

function signatureOk(algorithm: 'sha256' | 'sha1', data: Buffer, publicKeyDer: Buffer, signature: Buffer): boolean {
  try {
    return verify(algorithm, data, createPublicKey({ key: publicKeyDer, format: 'der', type: 'spki' }), signature)
  } catch {
    return false
  }
}

/**
 * Returns the ZIP inside a CRX2 or CRX3 package, after checking that it is
 * correctly signed for `expectedId`. Throws if it isn't (unsigned packages and
 * plain ZIPs are refused).
 */
export function verifyCrx(crx: Buffer, expectedId: string): Buffer {
  if (crx.length < 16 || crx.toString('latin1', 0, 4) !== 'Cr24') throw new Error('Not a Chrome extension package.')
  const version = crx.readUInt32LE(4)

  if (version === 3) {
    const headerSize = crx.readUInt32LE(8)
    if (12 + headerSize > crx.length) throw new Error('Corrupt extension package (header).')
    const header = crx.subarray(12, 12 + headerSize)
    const zip = crx.subarray(12 + headerSize)

    const proofs: { publicKey: Buffer; signature: Buffer }[] = []
    let signedHeader: Buffer | undefined
    for (const f of fields(header)) {
      if ((f.field === 2 || f.field === 3) && f.bytes) {
        const proof = keyProof(f.bytes)
        if (proof) proofs.push(proof) // RSA (field 2) or ECDSA (field 3): both are checked with the key's own type
      }
      if (f.field === 10000) signedHeader = f.bytes
    }
    if (!signedHeader) throw new Error('The extension package is not signed.')
    let crxId: Buffer | undefined
    for (const f of fields(signedHeader)) if (f.field === 1) crxId = f.bytes
    if (!crxId || crxId.length !== 16 || !crxId.equals(idToBytes(expectedId)))
      throw new Error('The package is for a different extension than the one requested.')

    const signed = Buffer.concat([Buffer.from('CRX3 SignedData\0', 'latin1'), u32le(signedHeader.length), signedHeader, zip])
    const valid = proofs.some((p) => keyToId(p.publicKey) === expectedId && signatureOk('sha256', signed, p.publicKey, p.signature))
    if (!valid) throw new Error('The extension package’s signature is not valid.')
    return zip
  }

  if (version === 2) {
    const keyLen = crx.readUInt32LE(8)
    const sigLen = crx.readUInt32LE(12)
    if (16 + keyLen + sigLen > crx.length) throw new Error('Corrupt extension package (header).')
    const publicKey = crx.subarray(16, 16 + keyLen)
    const signature = crx.subarray(16 + keyLen, 16 + keyLen + sigLen)
    const zip = crx.subarray(16 + keyLen + sigLen)
    if (keyToId(publicKey) !== expectedId) throw new Error('The package is for a different extension than the one requested.')
    if (!signatureOk('sha1', zip, publicKey, signature)) throw new Error('The extension package’s signature is not valid.')
    return zip
  }

  throw new Error(`Unknown extension package version ${version}.`)
}
