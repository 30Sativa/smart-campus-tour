import { Box3, Mesh, Vector3, type BufferGeometry } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { describe, expect, it } from 'vitest'
import { glbProblem } from './map-model-file'
import {
  DEFAULT_SCAN_MODEL_OPTIONS, ScanModelError, absorbNearWalls, buildScanModel, cleanMask, exportScanModelGlb, findFurniture, mergeRectangles,
  occupiedMask, straightenWalls,
  wallGeometry, type ScanRaster, type WallSegment,
} from './scan-model'

// ADR-0103: the model built from a scan. Rows are drawn top image row first: '#' wall, '.' free, '?' unknown.
function raster(rows: string[], { resolution = 0.05, origin = [0, 0, 0] as [number, number, number] } = {}): ScanRaster {
  const height = rows.length, width = rows[0].length
  const pixels = new Uint8ClampedArray(width * height * 4)
  rows.forEach((row, r) => [...row].forEach((cell, c) => {
    const value = cell === '#' ? 0 : cell === '.' ? 255 : 128
    pixels.set([value, value, value, 255], (r * width + c) * 4)
  }))
  return { width, height, resolution, origin, pixels }
}
const noCleaning = { ...DEFAULT_SCAN_MODEL_OPTIONS, closeCells: 0, minClusterCells: 0, straighten: false, furniture: false }

function trianglesOf(geometry: BufferGeometry) {
  const position = geometry.getAttribute('position'), index = geometry.getIndex()!
  const at = (i: number) => new Vector3().fromBufferAttribute(position, index.getX(i))
  return Array.from({ length: index.count / 3 }, (_, t) => [at(t * 3), at(t * 3 + 1), at(t * 3 + 2)])
}
const normalOf = ([a, b, c]: Vector3[]) => b.clone().sub(a).cross(c.clone().sub(a)).normalize()

/** A width × height mask with the cells `wall(c, r)` marks. */
function maskOf(width: number, height: number, wall: (c: number, r: number) => boolean) {
  const mask = new Uint8Array(width * height)
  for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) if (wall(c, r)) mask[r * width + c] = 1
  return mask
}
/** Marks the cells under a line from (x0, y0) to (x1, y1), in image cell units. */
function drawLine(mask: Uint8Array, width: number, [x0, y0]: number[], [x1, y1]: number[]) {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 5)
  for (let i = 0; i <= steps; i++) mask[Math.floor(y0 + (y1 - y0) * i / steps) * width + Math.floor(x0 + (x1 - x0) * i / steps)] = 1
}
const lengthOf = ({ from, to }: Pick<WallSegment, 'from' | 'to'>) => Math.hypot(to[0] - from[0], to[1] - from[1])
const directionOf = ({ from, to }: WallSegment) => Math.atan2(to[1] - from[1], to[0] - from[0])
/** Distance from a point to the infinite line through a segment. */
const offLine = ([x, y]: [number, number], { from, to }: WallSegment) =>
  Math.abs((to[0] - from[0]) * (from[1] - y) - (from[0] - x) * (to[1] - from[1])) / lengthOf({ from, to })

describe('scan model (ADR-0103)', () => {
  it('reads only occupied cells as walls', () => {
    expect([...occupiedMask(raster(['#.?', '.#.']))]).toEqual([1, 0, 0, 0, 1, 0])
  })

  it('merges a solid block into one rectangle and an L into two', () => {
    const block = raster(['###', '###'])
    expect(mergeRectangles(occupiedMask(block), 3, 2)).toEqual([{ c0: 0, r0: 0, c1: 2, r1: 1 }])
    const l = raster(['#..', '#..', '###'])
    expect(mergeRectangles(occupiedMask(l), 3, 3)).toEqual([{ c0: 0, r0: 0, c1: 0, r1: 2 }, { c0: 1, r0: 2, c1: 2, r1: 2 }])
  })

  it('drops small clusters and joins a wall broken by one missed cell, but keeps a doorway open', () => {
    const rows = [
      '##.##################.........##########',
      '........................................',
      '........................................',
      '........................................',
      '..........#.............................',
    ]
    const { width, height } = raster(rows)
    const { mask, dropped } = cleanMask(occupiedMask(raster(rows)), width, height, { closeCells: 1, minClusterCells: 3 })
    const top = [...mask.slice(0, width)].map(v => v ? '#' : '.').join('')
    expect(top).toBe('#####################.........##########')
    expect(mask[4 * width + 10]).toBe(0)
    expect(dropped).toBe(1)
  })

  it('places walls in the map frame at glTF (x, height, −y), with the scan origin and yaw', () => {
    // One wall cell in the bottom-left corner of a 0.5 m grid whose origin is (10, 20).
    const scan = raster(['..', '#.'], { resolution: 0.5, origin: [10, 20, 0] })
    const { scene } = buildScanModel(scan, noCleaning)
    const walls = scene.getObjectByName('ScanWalls') as Mesh
    const box = new Box3().setFromBufferAttribute(walls.geometry.getAttribute('position') as never)
    box.min.toArray().forEach((value, i) => expect(value).toBeCloseTo([10, 0, -20.5][i]))
    box.max.toArray().forEach((value, i) => expect(value).toBeCloseTo([10.5, 1.2, -20][i]))

    const turned = raster(['#'], { resolution: 1, origin: [0, 0, Math.PI / 2] })
    const geometry = wallGeometry(turned, [{ c0: 0, r0: 0, c1: 0, r1: 0 }], 1)
    const turnedBox = new Box3().setFromBufferAttribute(geometry.getAttribute('position') as never)
    // The cell spans map x in [-1, 0] and y in [0, 1] after a quarter turn, so glTF z is in [-1, 0].
    expect(turnedBox.min.x).toBeCloseTo(-1); expect(turnedBox.max.x).toBeCloseTo(0)
    expect(turnedBox.min.z).toBeCloseTo(-1); expect(turnedBox.max.z).toBeCloseTo(0)
  })

  it('winds every wall face outward and every top face up', () => {
    const geometry = wallGeometry(raster(['##', '#.']), [{ c0: 0, r0: 0, c1: 1, r1: 0 }], 1.2)
    const centre = new Vector3(0.05, 0.6, -0.075)
    const triangles = trianglesOf(geometry)
    expect(triangles).toHaveLength(10)
    for (const triangle of triangles) {
      const middle = triangle.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(3)
      expect(normalOf(triangle).dot(middle.sub(centre))).toBeGreaterThan(0)
    }
  })

  it('lays the floor under the seen area only, facing up', () => {
    const { scene, stats } = buildScanModel(raster(['????', '?#.?', '?..?', '????'], { resolution: 1 }), noCleaning)
    const floor = scene.getObjectByName('ScanFloor') as Mesh
    const box = new Box3().setFromBufferAttribute(floor.geometry.getAttribute('position') as never)
    expect([box.min.x, box.max.x, box.min.z, box.max.z]).toEqual([1, 3, -3, -1])
    expect(normalOf(trianglesOf(floor.geometry)[0]).y).toBeCloseTo(1)
    expect(stats).toEqual({ wallCells: 1, droppedCells: 0, straightWalls: 0, furniture: 0, boxes: 1, triangles: 12 })
  })

  it('turns a wobbly scanned wall into straight walls on its middle line, and keeps a doorway open', () => {
    // 0.05 m cells: a wall along row 10 or 11 (lidar wobble), a 1 m doorway from column 40 to 59.
    const width = 100, height = 20
    const mask = maskOf(width, height, (c, r) => (c < 40 || c >= 60) && (r === 10 + (Math.floor(c / 3) % 2) || (c % 7 === 0 && r === 11)))
    const { angles, segments, rest } = straightenWalls(mask, width, 0.05)
    expect(angles[0]).toBeCloseTo(0)
    expect(segments).toHaveLength(2)
    for (const segment of segments) {
      expect(segment.from[1]).toBeCloseTo(segment.to[1])
      expect(segment.from[1]).toBeGreaterThanOrEqual(10.5)
      expect(segment.from[1]).toBeLessThanOrEqual(11.5)
      expect(lengthOf(segment)).toBeCloseTo(40, 0)
    }
    const [left, right] = [...segments].sort((a, b) => a.from[0] - b.from[0])
    expect(Math.min(right.from[0], right.to[0]) - Math.max(left.from[0], left.to[0])).toBeCloseTo(20, 0)
    expect(rest.reduce((sum, v) => sum + v, 0)).toBe(0)
  })

  it('finds a room drawn at an angle, straightens its four walls along that angle and joins the corners', () => {
    const width = 120, height = 110, turn = 25 * Math.PI / 180
    const at = (x: number, y: number) => [60 + x * Math.cos(turn) - y * Math.sin(turn), 55 + x * Math.sin(turn) + y * Math.cos(turn)]
    const corners = [at(-30, -20), at(30, -20), at(30, 20), at(-30, 20)]
    const mask = new Uint8Array(width * height)
    corners.forEach((corner, i) => drawLine(mask, width, corner, corners[(i + 1) % 4]))
    const { angles, segments, rest } = straightenWalls(mask, width, 0.05)
    expect(angles[0] * 180 / Math.PI).toBeCloseTo(25, 0)
    expect(segments).toHaveLength(4)
    for (const segment of segments) {
      const off = ((directionOf(segment) - turn) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2)
      expect(Math.min(off, Math.PI / 2 - off)).toBeLessThan(0.001)
    }
    expect(segments.map(lengthOf).sort((a, b) => a - b).map(Math.round)).toEqual([42, 42, 62, 62])
    // Every wall end sits half a thickness (0.1 m = 2 cells) past the line of the wall it meets.
    for (const segment of segments) for (const end of [segment.from, segment.to]) {
      const meets = segments.filter(other => other !== segment && Math.abs(offLine(end, other) - 1) < 0.6)
      expect(meets).toHaveLength(1)
    }
    expect(rest.reduce((sum, v) => sum + v, 0)).toBeLessThan(10)
  })

  it('leaves short things like a cabinet or a pillar in their scanned shape', () => {
    const width = 30, height = 30
    // A 0.3 m pillar and a 1 m × 0.7 m table, both scanned solid.
    const mask = maskOf(width, height, (c, r) => (c >= 2 && c < 8 && r >= 2 && r < 8) || (c >= 8 && c < 28 && r >= 14 && r < 28))
    const { segments, rest } = straightenWalls(mask, width, 0.05)
    expect(segments).toEqual([])
    expect([...rest]).toEqual([...mask])
  })

  it('leaves a round pillar, scanned as a hollow ring, as it is', () => {
    // A 0.5 m ring: each of its sides is 10 cells, as long as the shortest wall.
    const width = 30, height = 30
    const mask = maskOf(width, height, (c, r) => Math.abs(Math.hypot(c - 14.5, r - 14.5) - 4.7) < 0.6)
    const { segments, rest } = straightenWalls(mask, width, 0.05)
    expect(segments).toEqual([])
    expect([...rest]).toEqual([...mask])
  })

  it('builds straight walls into the model and counts them', () => {
    const rows = Array.from({ length: 12 }, (_, r) => r === 5 ? '#'.repeat(30) : r === 6 ? '#.'.repeat(15) : '.'.repeat(30))
    const { scene, stats } = buildScanModel(raster(rows))
    expect(stats).toMatchObject({ straightWalls: 1, boxes: 1, triangles: 12 })
    const walls = scene.getObjectByName('ScanWalls') as Mesh
    const box = new Box3().setFromBufferAttribute(walls.geometry.getAttribute('position') as never)
    // 30 cells of 0.05 m along x, one straight wall 0.1 m thick.
    expect(box.max.x - box.min.x).toBeCloseTo(1.5)
    expect(box.max.z - box.min.z).toBeCloseTo(0.1)
  })

  it('still straightens a short wall standing alone', () => {
    const width = 30, height = 30
    const mask = maskOf(width, height, (c, r) => r === 15 && c >= 5 && c < 21)
    expect(straightenWalls(mask, width, 0.05).segments).toHaveLength(1)
  })

  it('takes a wall scanned thick and jagged in several passes as one straight wall', () => {
    // Rows 10 to 14 (0.25 m) along the whole wall, with a spike out to row 16 every 9 cells.
    const width = 80, height = 30
    const mask = maskOf(width, height, (c, r) => c >= 5 && c < 75 && ((r >= 10 && r <= 14 && (c + r) % 5 !== 0) || (c % 9 === 0 && r <= 16 && r >= 10)))
    const { segments, rest } = straightenWalls(mask, width, 0.05)
    expect(segments).toHaveLength(1)
    expect(segments[0].from[1]).toBeGreaterThan(11)
    expect(segments[0].from[1]).toBeLessThan(14)
    expect(lengthOf(segments[0])).toBeCloseTo(70, 0)
    absorbNearWalls(rest, width, height, segments, 3)
    expect(rest.reduce((sum, v) => sum + v, 0)).toBe(0)
  })

  it('absorbs only cells close to a wall line, not a thing standing off it', () => {
    const width = 40, height = 20
    const mask = maskOf(width, height, (c, r) => (r === 8 && c === 10) || (r === 13 && c === 20) || (r === 17 && c === 30))
    const wall: WallSegment = { from: [0, 10.5], to: [40, 10.5], halfWidth: 0.5 }
    expect(absorbNearWalls(mask, width, height, [wall], 3)).toBe(2)
    expect(mask[17 * width + 30]).toBe(1)
  })

  it('turns the legs of a table into one low box over them and drops a lone speck', () => {
    // A 1.2 m × 0.6 m table: four 2 × 2 cell legs at its corners; a stray speck far off; a 0.5 m pillar.
    const width = 80, height = 60
    const leg = (c: number, r: number, c0: number, r0: number) => c >= c0 && c < c0 + 2 && r >= r0 && r < r0 + 2
    const mask = maskOf(width, height, (c, r) => leg(c, r, 10, 10) || leg(c, r, 32, 10) || leg(c, r, 10, 20) || leg(c, r, 32, 20)
      || leg(c, r, 60, 50) || (c >= 60 && c < 70 && r >= 10 && r < 20))
    const { footprints, rest, dropped } = findFurniture(mask, width, height, 0.05)
    expect(footprints).toHaveLength(1)
    const xs = footprints[0].map(p => p[0]), ys = footprints[0].map(p => p[1])
    expect(Math.min(...xs)).toBeCloseTo(10); expect(Math.max(...xs)).toBeCloseTo(34)
    expect(Math.min(...ys)).toBeCloseTo(10); expect(Math.max(...ys)).toBeCloseTo(22)
    expect(dropped).toBe(4)
    expect(rest.reduce((sum, v) => sum + v, 0)).toBe(100)
  })

  it('cuts a classroom of desk legs into tiles instead of one huge box', () => {
    // Legs every 0.5 m over 5 m × 3 m: one linked group, far bigger than a table.
    const width = 120, height = 80
    const mask = maskOf(width, height, (c, r) => c >= 10 && c < 110 && r >= 10 && r < 70 && (c - 10) % 10 < 2 && (r - 10) % 10 < 2)
    const { footprints, dropped } = findFurniture(mask, width, height, 0.05)
    expect(footprints.length).toBeGreaterThan(4)
    expect(dropped).toBe(0)
    for (const box of footprints) {
      const xs = box.map(p => p[0]), ys = box.map(p => p[1])
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(31)
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(31)
    }
  })

  it('builds furniture into the model as its own low mesh and counts it', () => {
    const rows = Array.from({ length: 40 }, (_, r) => Array.from({ length: 60 }, (_, c) =>
      r === 2 ? '#' : [10, 11, 20, 21].includes(r) && [10, 11, 32, 33].includes(c) ? '#' : '.').join(''))
    const { scene, stats } = buildScanModel(raster(rows))
    expect(stats).toMatchObject({ straightWalls: 1, furniture: 1, boxes: 2 })
    const table = scene.getObjectByName('ScanFurniture') as Mesh
    const box = new Box3().setFromBufferAttribute(table.geometry.getAttribute('position') as never)
    expect(box.max.y).toBeCloseTo(0.75)
    expect(box.max.x - box.min.x).toBeCloseTo(1.2)
    expect(box.max.z - box.min.z).toBeCloseTo(0.6)
  })

  it('refuses a scan with no wall at all', () => {
    expect(() => buildScanModel(raster(['...', '...']))).toThrow(ScanModelError)
  })

  it('exports a self-contained glb that the upload check accepts and three reads back at the same place', async () => {
    const scan = raster(['#####', '#...#', '#...#', '#####'], { resolution: 0.5, origin: [2, -1, 0] })
    const { scene } = buildScanModel(scan, noCleaning)
    const bytes = await exportScanModelGlb(scene)
    expect(glbProblem('scan.glb', bytes)).toBeNull()
    const gltf = await new GLTFLoader().parseAsync(bytes, '')
    const names: string[] = []
    gltf.scene.traverse(child => { if (child instanceof Mesh) names.push(child.name) })
    expect(names.sort()).toEqual(['ScanFloor', 'ScanWalls'])
    const box = new Box3().setFromObject(gltf.scene)
    expect(box.min.x).toBeCloseTo(2); expect(box.max.x).toBeCloseTo(4.5)
    expect(box.min.y).toBeCloseTo(0); expect(box.max.y).toBeCloseTo(1.2)
    expect(box.min.z).toBeCloseTo(-1); expect(box.max.z).toBeCloseTo(1)
  })
})
