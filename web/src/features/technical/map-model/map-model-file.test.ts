import { describe, expect, it } from 'vitest'
import {
  foldAngle, glbProblem, isManualLandmarks, manualLandmarks, MAP_MODEL_MAX_BYTES, planPoint, sameFit, sha256Hex, turnFitAbout,
} from './map-model-file'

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

describe('hand alignment (ADR-0100, update 18/12/2026)', () => {
  const base = { theta: 0, scale: 1, x0: 0, y0: 0, z0: 0, medianResidualMeters: null, maxResidualMeters: null }

  it('turns and scales about the pivot, which stays where it was on the model', () => {
    const start = { ...base, theta: 0.3, scale: 1.1, x0: 4, y0: -2 }
    const pivot = { x: 12, y: 7 }
    const turned = turnFitAbout(start, pivot, 1.2, 1.5)
    expect(turned.theta).toBeCloseTo(1.2)
    expect(turned.scale).toBe(1.5)
    const before = planPoint(start, pivot.x, pivot.y), after = planPoint(turned, pivot.x, pivot.y)
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
  })

  it('keeps the scale inside what the server accepts and folds the angle', () => {
    expect(turnFitAbout(base, { x: 0, y: 0 }, 0, 9).scale).toBe(2)
    expect(turnFitAbout(base, { x: 0, y: 0 }, 0, 0.1).scale).toBe(0.5)
    expect(foldAngle(3 * Math.PI / 2)).toBeCloseTo(-Math.PI / 2)
    expect(foldAngle(-Math.PI)).toBe(Math.PI)
  })

  it('records the fit as four map points and where it puts them on the model', () => {
    const fit = { ...base, theta: Math.PI / 2, scale: 2, x0: 1, y0: 3 }
    const landmarks = manualLandmarks(fit)
    expect(landmarks).toEqual([
      { mapX: 0, mapY: 0, modelX: 1, modelZ: -3 }, { mapX: 10, mapY: 0, modelX: 1, modelZ: -23 },
      { mapX: 10, mapY: 10, modelX: -19, modelZ: -23 }, { mapX: 0, mapY: 10, modelX: -19, modelZ: -3 },
    ])
    expect(isManualLandmarks(landmarks)).toBe(true)
    expect(isManualLandmarks(landmarks.slice(0, 3))).toBe(false)
    expect(isManualLandmarks([{ mapX: 1, mapY: 0, modelX: 0, modelZ: 0 }, ...landmarks.slice(1)])).toBe(false)
  })

  it('tells a fit back on the scan 1:1 from one still moved', () => {
    expect(sameFit(turnFitAbout(turnFitAbout(base, { x: 5, y: 5 }, 0.1, 1), { x: 5, y: 5 }, 0, 1), base)).toBe(true)
    expect(sameFit({ ...base, x0: 0.01 }, base)).toBe(false)
    // The height is not a floor placement: it is kept through a turn and not compared.
    expect(turnFitAbout({ ...base, z0: 1.2 }, { x: 5, y: 5 }, 0.3, 1.1).z0).toBe(1.2)
    expect(sameFit({ ...base, z0: 3 }, base)).toBe(true)
  })
})
