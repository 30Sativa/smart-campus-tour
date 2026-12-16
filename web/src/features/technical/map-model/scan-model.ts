import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Uint32BufferAttribute, Vector3 } from 'three'
import { imageToRos, type GridGeometry } from '../../administration/pois/map/occupancy-grid'

/**
 * ADR-0103: a 3D model built from a map version's own scan, with no hand work and no AI. The occupied cells of the
 * occupancy grid become walls of one fixed height; everything is in the ROS `map` frame, drawn at glTF (x, height, −y),
 * so the model saves with the IDENTITY fit of ADR-0100 and needs no landmarks.
 *
 *   occupied mask → closing (joins walls broken by a missed cell) → drop small clusters (chair legs, people walking by)
 *   → merge cells into rectangles (greedy meshing) → extrude each rectangle → one wall mesh + one floor quad → .glb
 */

/** A decoded scan: the trinary RGBA raster of `parseVersionedMapPackage` (0 occupied, 255 free, 128 unknown). */
export type ScanRaster = GridGeometry & { pixels: Uint8ClampedArray }

export type ScanModelOptions = {
  /** Wall height in metres. Low on purpose: the twin is seen from above and tall walls hide the robot and the stops. */
  wallHeight: number
  /** Cells a wall may grow by and shrink back (morphological closing), joining gaps this wide. 0 turns it off. */
  closeCells: number
  /** Occupied clusters (8-connected) with fewer cells than this are noise and are dropped. */
  minClusterCells: number
}

export const SCAN_MODEL_WALL_HEIGHT_M = 1.2
export const DEFAULT_SCAN_MODEL_OPTIONS: ScanModelOptions = { wallHeight: SCAN_MODEL_WALL_HEIGHT_M, closeCells: 1, minClusterCells: 6 }
/** Above this the scan is mostly noise; the model would be slow everywhere. */
export const MAX_SCAN_MODEL_BOXES = 60_000

export type ScanModelStats = { wallCells: number; droppedCells: number; boxes: number; triangles: number }

/** Rectangle of cells, inclusive: columns c0..c1, image rows r0..r1 (row 0 at the top of the image). */
export type CellRect = { c0: number; r0: number; c1: number; r1: number }

export class ScanModelError extends Error {}

/** Occupied cells of the raster as a 0/1 mask, row-major from the top image row. */
export function occupiedMask(raster: ScanRaster): Uint8Array {
  const { width, height, pixels } = raster
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || pixels.length !== width * height * 4)
    throw new ScanModelError('Bản quét không đọc được.')
  const mask = new Uint8Array(width * height)
  for (let i = 0; i < mask.length; i++) mask[i] = pixels[i * 4] === 0 && pixels[i * 4 + 3] === 255 ? 1 : 0
  return mask
}

/** Square structuring element of radius r; `grow` dilates, otherwise erodes. Cells past the edge never count. */
function morph(mask: Uint8Array, width: number, height: number, r: number, grow: boolean): Uint8Array {
  // Separable: rows first, then columns.
  const pass = (source: Uint8Array, horizontal: boolean) => {
    const out = new Uint8Array(source.length)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      let hit = grow ? 0 : 1
      for (let d = -r; d <= r; d++) {
        const xx = horizontal ? x + d : x, yy = horizontal ? y : y + d
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue
        const value = source[yy * width + xx]
        if (grow ? value : !value) { hit = grow ? 1 : 0; break }
      }
      out[y * width + x] = hit
    }
    return out
  }
  return pass(pass(mask, true), false)
}

/** Closing, then drops clusters below `minClusterCells`. Returns the cleaned mask and how many cells were dropped. */
export function cleanMask(mask: Uint8Array, width: number, height: number, { closeCells, minClusterCells }: Pick<ScanModelOptions, 'closeCells' | 'minClusterCells'>) {
  let out = closeCells > 0 ? morph(morph(mask, width, height, closeCells, true), width, height, closeCells, false) : mask.slice()
  // Closing never removes a wall cell; at the raster edge, where erosion sees fewer neighbours, keep the originals.
  if (closeCells > 0) out = out.map((value, i) => value | mask[i])
  let dropped = 0
  if (minClusterCells > 1) {
    const seen = new Uint8Array(out.length)
    const stack = new Int32Array(out.length)
    const members: number[] = []
    for (let start = 0; start < out.length; start++) {
      if (!out[start] || seen[start]) continue
      let top = 0
      stack[top++] = start
      seen[start] = 1
      members.length = 0
      while (top) {
        const cell = stack[--top]
        members.push(cell)
        const x = cell % width, y = (cell - x) / width
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue
          const next = yy * width + xx
          if (out[next] && !seen[next]) { seen[next] = 1; stack[top++] = next }
        }
      }
      if (members.length < minClusterCells) {
        for (const cell of members) out[cell] = 0
        dropped += members.length
      }
    }
  }
  return { mask: out, dropped }
}

/** Greedy meshing: each run of cells grows right, then down while every cell below is still free to take. */
export function mergeRectangles(mask: Uint8Array, width: number, height: number): CellRect[] {
  const used = new Uint8Array(mask.length)
  const rects: CellRect[] = []
  for (let r0 = 0; r0 < height; r0++) for (let c0 = 0; c0 < width; c0++) {
    const start = r0 * width + c0
    if (!mask[start] || used[start]) continue
    let c1 = c0
    while (c1 + 1 < width && mask[start + c1 + 1 - c0] && !used[start + c1 + 1 - c0]) c1++
    let r1 = r0
    grow: while (r1 + 1 < height) {
      const row = (r1 + 1) * width
      for (let c = c0; c <= c1; c++) if (!mask[row + c] || used[row + c]) break grow
      r1++
    }
    for (let r = r0; r <= r1; r++) used.fill(1, r * width + c0, r * width + c1 + 1)
    rects.push({ c0, r0, c1, r1 })
    if (rects.length > MAX_SCAN_MODEL_BOXES) throw new ScanModelError('Bản quét quá nhiễu để dựng mô hình 3D. Hãy quét lại hoặc dọn bản đồ trước.')
  }
  return rects
}

/** Image corner (u, v) to glTF (x, height, −y) through the version's own origin, yaw included. */
const corner = (grid: GridGeometry, u: number, v: number, y: number): [number, number, number] => {
  const ros = imageToRos(grid, { u, v })
  return [ros.x, y, -ros.y]
}

/** Appends the two triangles of quad a b c d (in order around it), wound so the face points along `outward`. */
function quad(index: number[], positions: number[], ids: [number, number, number, number], outward: Vector3) {
  const p = (i: number) => new Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])
  const [a, b, c, d] = ids
  const normal = p(b).sub(p(a)).cross(p(c).sub(p(a)))
  if (normal.dot(outward) >= 0) index.push(a, b, c, a, c, d)
  else index.push(a, c, b, a, d, c)
}

/** Walls: 8 corners per rectangle, its top and four sides (the bottom is never seen). No normals: glTF asks for flat ones. */
export function wallGeometry(grid: GridGeometry, rects: CellRect[], wallHeight: number): BufferGeometry {
  const positions: number[] = []
  const index: number[] = []
  const up = new Vector3(0, 1, 0)
  for (const { c0, r0, c1, r1 } of rects) {
    const base = positions.length / 3
    // Image corners around the rectangle: top-left, top-right, bottom-right, bottom-left (image rows grow downward).
    const ring: Array<[number, number]> = [[c0, r0], [c1 + 1, r0], [c1 + 1, r1 + 1], [c0, r1 + 1]]
    for (const [u, v] of ring) positions.push(...corner(grid, u, v, 0))
    for (const [u, v] of ring) positions.push(...corner(grid, u, v, wallHeight))
    const centre = new Vector3()
    for (let i = 0; i < 8; i++) centre.add(new Vector3(positions[(base + i) * 3], positions[(base + i) * 3 + 1], positions[(base + i) * 3 + 2]))
    centre.divideScalar(8)
    quad(index, positions, [base + 4, base + 5, base + 6, base + 7], up)
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      const mid = new Vector3(
        (positions[(base + i) * 3] + positions[(base + j) * 3]) / 2, wallHeight / 2,
        (positions[(base + i) * 3 + 2] + positions[(base + j) * 3 + 2]) / 2)
      quad(index, positions, [base + i, base + j, base + 4 + j, base + 4 + i], mid.sub(centre))
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(new Uint32BufferAttribute(index, 1))
  return geometry
}

/** Floor: one quad under every cell the robot saw (free or wall), unknown margins left out. */
export function floorGeometry(raster: ScanRaster): BufferGeometry | null {
  const { width, height, pixels } = raster
  let c0 = width, r0 = height, c1 = -1, r1 = -1
  for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) {
    const value = pixels[(r * width + c) * 4]
    if (value !== 0 && value !== 255) continue
    if (c < c0) c0 = c
    if (c > c1) c1 = c
    if (r < r0) r0 = r
    if (r > r1) r1 = r
  }
  if (c1 < 0) return null
  const positions = [[c0, r0], [c1 + 1, r0], [c1 + 1, r1 + 1], [c0, r1 + 1]].flatMap(([u, v]) => corner(raster, u, v, 0))
  const index: number[] = []
  quad(index, positions, [0, 1, 2, 3], new Vector3(0, 1, 0))
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(index)
  return geometry
}

/** The model as a three.js group: ScanWalls and ScanFloor meshes, in metres, Y up, floor at 0. */
export function buildScanModel(raster: ScanRaster, options: ScanModelOptions = DEFAULT_SCAN_MODEL_OPTIONS): { scene: Group; stats: ScanModelStats } {
  if (!(options.wallHeight > 0)) throw new ScanModelError('Chiều cao tường phải lớn hơn 0.')
  const { width, height } = raster
  const raw = occupiedMask(raster)
  const { mask, dropped } = cleanMask(raw, width, height, options)
  const rects = mergeRectangles(mask, width, height)
  if (!rects.length) throw new ScanModelError('Bản quét không có tường nào để dựng mô hình 3D.')
  const scene = new Group()
  scene.name = 'Scan model'
  const floor = floorGeometry(raster)
  if (floor) {
    const mesh = new Mesh(floor, new MeshStandardMaterial({ name: 'Scan floor', color: '#eef2f6', roughness: 0.95 }))
    mesh.name = 'ScanFloor'
    scene.add(mesh)
  }
  const walls = new Mesh(wallGeometry(raster, rects, options.wallHeight), new MeshStandardMaterial({ name: 'Scan walls', color: '#b8c4d2', roughness: 0.85 }))
  walls.name = 'ScanWalls'
  scene.add(walls)
  let wallCells = 0
  for (const value of mask) wallCells += value
  return { scene, stats: { wallCells, droppedCells: dropped, boxes: rects.length, triangles: rects.length * 10 + (floor ? 2 : 0) } }
}

/** Binary glTF of the model, through three's own exporter (no new dependency). */
export async function exportScanModelGlb(scene: Group): Promise<ArrayBuffer> {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
  const result = await new GLTFExporter().parseAsync(scene, { binary: true })
  if (!(result instanceof ArrayBuffer)) throw new ScanModelError('Không xuất được tệp .glb.')
  return result
}
