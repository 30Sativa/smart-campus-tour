import { describe, expect, it } from 'vitest'
import { IDENTITY_FIT, planPoint } from './map-model-file'
import { moveByDrag, turnByDrag, wallOverlayRgba } from './scan-overlay'

function rgba(values: number[][]) {
  const height = values.length, width = values[0].length
  const pixels = new Uint8ClampedArray(width * height * 4)
  values.flat().forEach((value, i) => { pixels.set([value, value, value, 255], i * 4) })
  return { pixels, width, height }
}

describe('wallOverlayRgba', () => {
  it('keeps only wall cells, opaque, and turns the rows bottom-up for a texture', () => {
    // Top row: a wall then free; bottom row: unknown then a wall.
    const { pixels, width, height } = rgba([[0, 255], [128, 0]])
    const out = wallOverlayRgba(pixels, width, height, [1, 2, 3])
    expect(Array.from(out)).toEqual([
      0, 0, 0, 0, 1, 2, 3, 255, // bottom row first: unknown is clear, the wall is drawn
      1, 2, 3, 255, 0, 0, 0, 0, // then the top row: the wall is drawn, free is clear
    ])
  })

  it('leaves transparent cells clear', () => {
    const pixels = new Uint8ClampedArray([0, 0, 0, 0])
    expect(Array.from(wallOverlayRgba(pixels, 1, 1))).toEqual([0, 0, 0, 0])
  })
})

describe('dragging the scan', () => {
  it('moves the scan by the distance dragged on the floor, keeping turn and scale', () => {
    const fit = { ...IDENTITY_FIT, theta: 0.3, scale: 1.2, x0: 1, y0: -1, medianResidualMeters: 0.1 }
    const moved = moveByDrag(fit, { x: 2, y: 2 }, { x: 5, y: 1 })
    expect(moved).toMatchObject({ theta: 0.3, scale: 1.2, x0: 4, y0: -2, medianResidualMeters: null })
  })

  it('turns the scan about its centre by the angle swept around it', () => {
    const pivot = { x: 5, y: 5 }
    // Pointer goes from east of the centre to north of it: a quarter turn to the left.
    const turned = turnByDrag(IDENTITY_FIT, pivot, { x: 8, y: 5 }, { x: 5, y: 9 })
    expect(turned.theta).toBeCloseTo(Math.PI / 2)
    expect(turned.scale).toBe(1)
    const centre = planPoint(turned, pivot.x, pivot.y)
    expect(centre.x).toBeCloseTo(5)
    expect(centre.y).toBeCloseTo(5)
  })
})
