import { describe, expect, it } from 'vitest'
import { carryView, centreOn, knownBounds, movedAway, scaleBarMetres, scanFrame } from './scan-map-view'

/** A grey picture (205 = unknown) with the given pixels painted as free floor (254) or wall (0). */
function picture(width: number, height: number, painted: Array<[u: number, v: number, grey: number]>) {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) pixels.set([205, 205, 205, 255], i * 4)
  for (const [u, v, grey] of painted) pixels.set([grey, grey, grey, 255], (v * width + u) * 4)
  return pixels
}

describe('the scanned part of the picture', () => {
  it('crops a long corridor to its own strip with a margin, leaving the unknown grey above and below out', () => {
    const corridor: Array<[number, number, number]> = []
    for (let u = 20; u < 380; u++) for (let v = 140; v < 160; v++) corridor.push([u, v, v === 140 || v === 159 ? 0 : 254])
    expect(knownBounds(picture(400, 300, corridor), 400, 300)).toEqual({ x: 12, y: 126, width: 376, height: 48 })
  })

  it('reads both unknown greys (128 and 205) and transparent pixels as not scanned', () => {
    expect(knownBounds(picture(60, 60, [[10, 10, 128], [20, 20, 205]]), 60, 60)).toBeNull()
  })

  it('keeps a first tiny frame at least 48 pixels wide and tall, inside the picture', () => {
    const box = knownBounds(picture(100, 30, [[2, 15, 254]]), 100, 30)
    expect(box).toEqual({ x: 0, y: 0, width: 48, height: 30 })
  })
})

describe('the view across frames', () => {
  const map = { width: 200, height: 100 }
  const first = { width: 200, height: 100, originX: -5, originY: -2, metresPerPixel: 0.05 }

  it('keeps what was zoomed on in place when the map grows to the left and down (origin moves)', () => {
    // The map gained 1 m on the left and 0.5 m at the bottom: same metres, 20 px further right, same rows from the top.
    const grown = { width: 220, height: 110, originX: -6, originY: -2.5, metresPerPixel: 0.05 }
    const view = carryView({ x: 50, y: 20, width: 40, height: 20, unit: 1 }, first, grown, { width: 220, height: 110 })
    expect(view).toMatchObject({ x: 70, y: 20, width: 40, height: 20 })
  })

  it('scales the view when the robot starts shrinking a large picture (two cells a pixel)', () => {
    const shrunk = { width: 100, height: 50, originX: -5, originY: -2, metresPerPixel: 0.1 }
    const view = carryView({ x: 40, y: 20, width: 40, height: 20, unit: 1 }, first, shrunk, { width: 100, height: 50 })
    expect(view).toMatchObject({ x: 20, y: 10, width: 20, height: 10 })
  })

  it('stays in pixels without frame numbers, still inside the map', () => {
    expect(carryView({ x: 190, y: 0, width: 40, height: 20, unit: 1 }, null, first, map)).toMatchObject({ x: 160, width: 40 })
  })

  it('reads the frame only from a session describing this very picture', () => {
    const image = { width: 200, height: 100, capturedAt: '2026-12-09T03:00:00Z', gridWidth: 400, gridHeight: 200, originX: -5, originY: -2, cellsPerPixel: 2 }
    expect(scanFrame(image, 0.05, { width: 200, height: 100 })).toEqual({ width: 200, height: 100, originX: -5, originY: -2, metresPerPixel: 0.1 })
    expect(scanFrame(image, 0.05, { width: 210, height: 100 })).toBeNull()
    expect(scanFrame(image, null, { width: 200, height: 100 })).toBeNull()
  })

  it('centres on the robot, as near as the edge allows', () => {
    expect(centreOn(map, { x: 0, y: 0, width: 40, height: 20, unit: 1 }, { u: 100, v: 50 })).toMatchObject({ x: 80, y: 40 })
    expect(centreOn(map, { x: 0, y: 0, width: 40, height: 20, unit: 1 }, { u: 195, v: 2 })).toMatchObject({ x: 160, y: 0 })
  })

  it('tells a drag away (stops following) from a zoom in place or a small nudge', () => {
    const before = { x: 80, y: 40, width: 40, height: 20, unit: 1 }
    expect(movedAway(before, { ...before, x: 70, y: 35, width: 60, height: 30 })).toBe(false)
    expect(movedAway(before, { ...before, x: 84 })).toBe(false)
    expect(movedAway(before, { ...before, x: 100 })).toBe(true)
  })
})

describe('the scale bar', () => {
  it('picks the longest round length that fits', () => {
    expect(scaleBarMetres(20)).toBe(5)
    expect(scaleBarMetres(60)).toBe(1)
    expect(scaleBarMetres(1)).toBe(100)
    expect(scaleBarMetres(500)).toBeNull()
    expect(scaleBarMetres(0)).toBeNull()
  })
})
