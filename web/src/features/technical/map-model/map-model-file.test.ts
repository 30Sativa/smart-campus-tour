import { describe, expect, it } from 'vitest'
import { glbProblem, MAP_MODEL_MAX_BYTES, sha256Hex } from './map-model-file'

/** A minimal binary glTF: 12-byte header, then one JSON chunk padded to 4 bytes. */
function glb(json: object, { magic = 0x46546c67, version = 2, lengthDelta = 0 } = {}) {
  let text = JSON.stringify(json)
  while (text.length % 4) text += ' '
  const body = new TextEncoder().encode(text)
  const bytes = new ArrayBuffer(20 + body.length)
  const view = new DataView(bytes)
  view.setUint32(0, magic, true)
  view.setUint32(4, version, true)
  view.setUint32(8, bytes.byteLength + lengthDelta, true)
  view.setUint32(12, body.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  new Uint8Array(bytes, 20).set(body)
  return bytes
}

const asset = { asset: { version: '2.0' } }

describe('glbProblem', () => {
  it('accepts a self-contained .glb', () => {
    expect(glbProblem('nha.glb', glb({ ...asset, buffers: [{ byteLength: 4 }], images: [{ uri: 'data:image/png;base64,AA==' }] }))).toBeNull()
  })

  it('rejects a file that is not binary glTF', () => {
    expect(glbProblem('nha.glb', glb(asset, { magic: 0x12345678 }))).toContain('không phải file .glb')
    expect(glbProblem('nha.glb', new ArrayBuffer(8))).toContain('không phải file .glb')
  })

  it('rejects glTF 1, a truncated file and a model that names other files', () => {
    expect(glbProblem('nha.glb', glb(asset, { version: 1 }))).toContain('phiên bản 2')
    expect(glbProblem('nha.glb', glb(asset, { lengthDelta: 8 }))).toContain('cắt ngắn')
    expect(glbProblem('nha.glb', glb({ ...asset, images: [{ uri: 'tuong.png' }] }))).toContain('tham chiếu file ngoài')
    expect(glbProblem('nha.glb', glb({ ...asset, buffers: [{ uri: 'nha.bin', byteLength: 4 }] }))).toContain('tham chiếu file ngoài')
  })

  it('rejects a file over 10 MB before reading it', () => {
    expect(glbProblem('nha.glb', new ArrayBuffer(MAP_MODEL_MAX_BYTES + 1))).toContain('vượt giới hạn 10 MB')
  })
})

describe('sha256Hex', () => {
  it('hashes the bytes as lowercase hex', async () => {
    expect(await sha256Hex(new TextEncoder().encode('abc').buffer as ArrayBuffer)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})
