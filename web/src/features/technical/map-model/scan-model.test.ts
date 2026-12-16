import { Box3, Mesh, Vector3, type BufferGeometry } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { describe, expect, it } from 'vitest'
import { glbProblem } from './map-model-file'
import {
  DEFAULT_SCAN_MODEL_OPTIONS, ScanModelError, buildScanModel, cleanMask, exportScanModelGlb, mergeRectangles, occupiedMask, wallGeometry,
  type ScanRaster,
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
const noCleaning = { ...DEFAULT_SCAN_MODEL_OPTIONS, closeCells: 0, minClusterCells: 0 }

function trianglesOf(geometry: BufferGeometry) {
  const position = geometry.getAttribute('position'), index = geometry.getIndex()!
  const at = (i: number) => new Vector3().fromBufferAttribute(position, index.getX(i))
  return Array.from({ length: index.count / 3 }, (_, t) => [at(t * 3), at(t * 3 + 1), at(t * 3 + 2)])
}
const normalOf = ([a, b, c]: Vector3[]) => b.clone().sub(a).cross(c.clone().sub(a)).normalize()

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
    expect(stats).toEqual({ wallCells: 1, droppedCells: 0, boxes: 1, triangles: 12 })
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
