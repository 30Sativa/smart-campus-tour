import { describe, expect, it } from 'vitest'
import { glbProblem, MAP_MODEL_MAX_BYTES, sha256Hex, solveMapModelFit } from './map-model-file'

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

describe('solveMapModelFit', () => {
  const theta = 0.6, scale = 1.05, x0 = 12.5, y0 = -4
  const toModel = (mapX: number, mapY: number) => {
    const planX = scale * (Math.cos(theta) * mapX - Math.sin(theta) * mapY) + x0
    const planY = scale * (Math.sin(theta) * mapX + Math.cos(theta) * mapY) + y0
    return { mapX, mapY, modelX: planX, modelZ: -planY }
  }

  it('recovers the angle, scale and offset of exact landmarks', () => {
    const result = solveMapModelFit([toModel(0, 0), toModel(10, 0), toModel(3, 8), toModel(-5, 4)])
    expect('fit' in result).toBe(true)
    if (!('fit' in result)) return
    expect(result.fit.theta).toBeCloseTo(theta, 9)
    expect(result.fit.scale).toBeCloseTo(scale, 9)
    expect(result.fit.x0).toBeCloseTo(x0, 9)
    expect(result.fit.y0).toBeCloseTo(y0, 9)
    expect(result.fit.maxResidualMeters).toBeCloseTo(0, 9)
  })

  it('refuses too few, collinear or wrongly scaled landmarks', () => {
    expect(solveMapModelFit([toModel(0, 0), toModel(1, 1)])).toEqual({ problem: expect.stringContaining('từ 3 đến 12') })
    expect(solveMapModelFit([toModel(0, 0), toModel(5, 5), toModel(10, 10)])).toEqual({ problem: expect.stringContaining('thẳng hàng') })
    const shrunk = [[0, 0], [10, 0], [0, 10]].map(([x, y]) => ({ mapX: x, mapY: y, modelX: x * 3, modelZ: -y * 3 }))
    expect(solveMapModelFit(shrunk)).toEqual({ problem: expect.stringContaining('đơn vị mét') })
    expect(solveMapModelFit([toModel(0, 0), toModel(10, 0), { ...toModel(3, 8), mapX: Number.NaN }])).toEqual({ problem: expect.stringContaining('±10000') })
  })
})
