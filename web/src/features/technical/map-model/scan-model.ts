import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Uint32BufferAttribute, Vector3 } from 'three'
import { imageToRos, type GridGeometry } from '../../administration/pois/map/occupancy-grid'

/**
 * ADR-0103: a 3D model built from a map version's own scan, with no hand work and no AI. The occupied cells of the
 * occupancy grid become walls of one fixed height; everything is in the ROS `map` frame, drawn at glTF (x, height, −y),
 * so the model saves with the IDENTITY fit of ADR-0100 and needs no landmarks.
 *
 *   occupied mask → closing (joins walls broken by a missed cell) → drop small clusters (chair legs, people walking by)
 *   → straighten: find the scan's main wall direction, turn long runs of wall cells into straight walls of one thickness,
 *     corners joined; what is not a straight wall (pillars, curves, clutter) stays as cells
 *   → absorb: cells sticking out of a straight wall by up to 0.15 m are that wall's scan jitter
 *   → furniture: the small specks (legs of tables and chairs: a 2D lidar sees only legs) are grouped by distance; a group
 *     of 3 or more becomes one low box over it, a lone speck is noise and is dropped
 *   → merge the rest into rectangles (greedy meshing) → extrude → wall mesh + furniture mesh + one floor quad → .glb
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
  /** Turns long runs of wall cells into straight walls (see `straightenWalls`). Off leaves every cell as it was scanned. */
  straighten: boolean
  /** Groups small specks into low furniture boxes and drops lone ones (see `findFurniture`). */
  furniture: boolean
}

export const SCAN_MODEL_WALL_HEIGHT_M = 1.2
export const DEFAULT_SCAN_MODEL_OPTIONS: ScanModelOptions = { wallHeight: SCAN_MODEL_WALL_HEIGHT_M, closeCells: 1, minClusterCells: 6, straighten: true, furniture: true }
/** Above this the scan is mostly noise; the model would be slow everywhere. */
export const MAX_SCAN_MODEL_BOXES = 60_000

export type ScanModelStats = { wallCells: number; droppedCells: number; straightWalls: number; furniture: number; boxes: number; triangles: number }

/** Straight walls, in metres so they mean the same at every map resolution. */
export const STRAIGHT_WALL = {
  /** A run of wall cells shorter than this is not a wall (a cabinet, a pillar) and keeps its scanned shape. */
  minLength: 0.5,
  /** Holes in a run up to this wide still count as one wall; a doorway is far wider. */
  maxGap: 0.15,
  /** Thickness every straight wall gets. The lidar sees one face of a wall, not its real thickness. */
  thickness: 0.1,
  /** A wall end this close to a crossing wall is drawn to meet it, closing corners and T-joints. */
  snap: 0.3,
  /** A wall scanned up to this thick (several passes, each a few cm off) is still one wall; thicker is a solid thing. */
  maxThickness: 0.3,
  /** Cells this close to a straight wall's scanned edge are its scan jitter and go into it. */
  absorb: 0.15,
  /**
   * A cluster that fits in a square this big is a pillar or a box (a round pillar scans as a ring), never walls, even
   * when its sides are `minLength`: the robot cannot have driven inside it, so it is no room.
   */
  pillar: 1.2,
} as const

/** Furniture, in metres. A 2D lidar at leg height sees a table or a chair as a few specks. */
export const FURNITURE = {
  /** A cluster at most this wide and long is a speck (a leg, a foot); anything bigger keeps its scanned shape. */
  speck: 0.25,
  /** Specks this close (centre to centre) belong to the same piece of furniture: the legs along a 1.2 m table. */
  link: 1.2,
  /** Fewer specks than this in a group are noise (a person walking by, a stray hit) and are dropped. */
  minSpecks: 3,
  /** A group up to this long and wide is one table; a bigger one (a classroom of desks) is cut into tiles this big. */
  tile: 1.5,
  maxLength: 3,
  /** Height of a furniture box: a table top. */
  height: 0.75,
} as const

/** Metres to cells, never below `least`, so a coarse map still gets usable sizes. */
const cellsOf = (metres: number, resolution: number, least: number) => Math.max(least, metres / resolution)

/** Centre line of a straight wall in image cell units (u right, v down; a cell's centre is at c + 0.5, r + 0.5). */
export type WallSegment = { from: [number, number]; to: [number, number]; /** Half the width the wall was scanned at. */ halfWidth: number }
/** Four corners of a wall's footprint, in order around it, in image cell units. */
export type Footprint = Array<[number, number]>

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

/**
 * The scan's main wall direction, in radians in [0, π/2): the turn that makes the most wall cells line up in rows and
 * columns. Each angle projects the cell centres on both axes; lined-up walls pile into few bins, so the sum of squared
 * bin counts peaks. Whole degrees first, then quarter degrees around the best. Directions within 4° of one in `avoid`
 * (already used) are skipped, so the next direction of a building with several wings comes out.
 */
export function dominantAngle(xs: Float64Array, ys: Float64Array, avoid: number[] = []): number {
  const avoided = (degrees: number) => avoid.some(a => {
    const d = Math.abs((((degrees - a * 180 / Math.PI) % 90) + 90) % 90)
    return Math.min(d, 90 - d) < 4
  })
  let reach = 1
  for (let i = 0; i < xs.length; i++) reach = Math.max(reach, Math.abs(xs[i]) + Math.abs(ys[i]))
  const size = 2 * Math.ceil(reach) + 2, offset = Math.ceil(reach) + 1
  const along = new Int32Array(size), across = new Int32Array(size)
  const score = (degrees: number) => {
    const angle = degrees * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle)
    along.fill(0); across.fill(0)
    let total = 0
    for (let i = 0; i < xs.length; i++) {
      const p = Math.floor(xs[i] * c + ys[i] * s) + offset, q = Math.floor(ys[i] * c - xs[i] * s) + offset
      total += 2 * along[p]++ + 1 + 2 * across[q]++ + 1
    }
    return total
  }
  let best = 0, bestScore = -1
  for (let degrees = 0; degrees < 90; degrees++) {
    if (avoided(degrees)) continue
    const value = score(degrees)
    if (value > bestScore) { bestScore = value; best = degrees }
  }
  const coarse = best
  for (let degrees = coarse - 0.75; degrees <= coarse + 0.75; degrees += 0.25) {
    const value = score(degrees)
    if (value > bestScore) { bestScore = value; best = degrees }
  }
  return ((best % 90) + 90) % 90 * Math.PI / 180
}

/** Turns of the main-direction search: a building with wings at other angles gets one turn per direction. */
const DIRECTION_ROUNDS = 4
/** A piece whose cells drift across the band by more than this per cell along it is a slanted wall: not taken here. */
const MAX_DRIFT = 0.05
/** Walls closer than this to parallel (sine of the angle between them) never join at a corner. */
const MIN_CORNER_SINE = Math.sin(20 * Math.PI / 180)
/** Spread across over spread along (principal axes) from which a small cluster counts as a pillar or a box. */
const PILLAR_ROUNDNESS = 0.6

type Line = WallSegment

/**
 * Straight walls from a cleaned mask, in rounds. Each round finds the main direction of the wall cells not yet taken,
 * turns the frame by it, and looks for walls along both families of lines of that frame. The densest band (3 cells
 * across, so a wobbly or thick wall fits) is taken first; its cells, in order along the band, split where a hole is
 * wider than `maxGap`; each piece at least `minLength` long, straight along the band (not a slanted wall cutting
 * through it) and thin (no cells a little further out, as a pillar or a table has) becomes one wall on the median line
 * of its cells, and the cells just beside it (a wall scanned thicker) go with it. Rounds stop when one finds no wall.
 * Wall ends then meet a crossing wall within `snap`, at the crossing. Cells left over keep their scanned shape in `rest`.
 */
export function straightenWalls(mask: Uint8Array, width: number, resolution: number) {
  const height = mask.length / width
  const pillar = Math.round(cellsOf(STRAIGHT_WALL.pillar, resolution, 4))
  // Pillars and boxes (a round pillar scans as a ring) keep their shape: their cells never enter the search.
  // Clusters of the mask grown by 0.15 m, so the arcs of one broken ring are judged together.
  const grown = morph(mask, width, height, Math.round(cellsOf(0.15, resolution, 1)), true)
  const kept = new Uint8Array(mask.length)
  for (const wide of clustersOf(grown, width, height)) {
    const cluster = wide.filter(cell => mask[cell])
    let c0 = Infinity, c1 = -Infinity, r0 = Infinity, r1 = -Infinity, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0
    for (const cell of cluster) {
      const c = cell % width, r = (cell - c) / width
      c0 = Math.min(c0, c); c1 = Math.max(c1, c); r0 = Math.min(r0, r); r1 = Math.max(r1, r)
      sx += c; sy += r; sxx += c * c; syy += r * r; sxy += c * r
    }
    if (c1 - c0 + 1 > pillar || r1 - r0 + 1 > pillar) continue
    // Round or square, not a piece of a thin wall: the cells spread about as far one way as the other (principal axes;
    // a ring or a block is 1, a straight piece near 0, an L with equal arms 0.5).
    const n = cluster.length, vx = sxx / n - (sx / n) ** 2, vy = syy / n - (sy / n) ** 2, cov = sxy / n - sx * sy / n / n
    const mid = (vx + vy) / 2, spread = Math.sqrt(((vx - vy) / 2) ** 2 + cov ** 2)
    if (mid + spread > 0 && Math.sqrt(Math.max(0, mid - spread) / (mid + spread)) >= PILLAR_ROUNDNESS) for (const cell of cluster) kept[cell] = 1
  }
  const cells: number[] = []
  for (let i = 0; i < mask.length; i++) if (mask[i] && !kept[i]) cells.push(i)
  const count = cells.length
  const xs = new Float64Array(count), ys = new Float64Array(count)
  cells.forEach((cell, i) => { xs[i] = cell % width + 0.5; ys[i] = Math.floor(cell / width) + 0.5 })
  const minLength = cellsOf(STRAIGHT_WALL.minLength, resolution, 4), maxGap = cellsOf(STRAIGHT_WALL.maxGap, resolution, 1)
  const thickness = cellsOf(STRAIGHT_WALL.thickness, resolution, 1), snap = cellsOf(STRAIGHT_WALL.snap, resolution, 2)
  const maxThickness = Math.round(cellsOf(STRAIGHT_WALL.maxThickness, resolution, 3))
  const taken = new Uint8Array(count)
  const lines: Line[] = []
  const angles: number[] = []

  for (let round = 0; round < DIRECTION_ROUNDS; round++) {
    const ids: number[] = []
    for (let i = 0; i < count; i++) if (!taken[i]) ids.push(i)
    if (ids.length < minLength) break
    const angle = dominantAngle(Float64Array.from(ids, i => xs[i]), Float64Array.from(ids, i => ys[i]), angles)
    const c = Math.cos(angle), s = Math.sin(angle)
    // Back from the turned frame: (p, q) → image (u, v).
    const image = (p: number, q: number): [number, number] => [p * c - q * s, p * s + q * c]
    // Family 0 runs along the direction (along = p, across = q); family 1 across it (along = q, across = p).
    const families = ([0, 1] as const).map(family => {
      const along = new Float64Array(count), across = new Float64Array(count)
      let low = Infinity, high = -Infinity
      for (const i of ids) {
        const p = xs[i] * c + ys[i] * s, q = ys[i] * c - xs[i] * s
        along[i] = family ? q : p
        across[i] = family ? p : q
        low = Math.min(low, Math.round(across[i])); high = Math.max(high, Math.round(across[i]))
      }
      const buckets: number[][] = Array.from({ length: high - low + 1 }, () => [])
      for (const i of ids) buckets[Math.round(across[i]) - low].push(i)
      return { family, along: (i: number) => along[i], across: (i: number) => across[i], low, buckets,
        counts: Int32Array.from(buckets, b => b.length), done: new Uint8Array(buckets.length) }
    })
    const claim = (i: number) => {
      taken[i] = 1
      for (const f of families) f.counts[Math.round(f.across(i)) - f.low]--
    }

    let found = 0
    for (;;) {
      let k = -1, bin = -1, most = -1
      families.forEach((f, family) => {
        for (let b = 0; b < f.counts.length; b++) {
          if (f.done[b]) continue
          const band = f.counts[b] + (b > 0 ? f.counts[b - 1] : 0) + (b + 1 < f.counts.length ? f.counts[b + 1] : 0)
          if (band > most) { most = band; k = family; bin = b }
        }
      })
      if (k < 0 || most < minLength) break
      const f = families[k]
      f.done[bin] = 1
      const members: number[] = []
      for (let b = Math.max(0, bin - 1); b <= Math.min(f.buckets.length - 1, bin + 1); b++) for (const i of f.buckets[b]) if (!taken[i]) members.push(i)
      members.sort((a, b) => f.along(a) - f.along(b))
      let start = 0
      for (let end = 1; end <= members.length; end++) {
        if (end < members.length && f.along(members[end]) - f.along(members[end - 1]) <= maxGap + 1) continue
        const piece = members.slice(start, end)
        start = end
        const a0 = f.along(piece[0]), a1 = f.along(piece[piece.length - 1])
        if (a1 - a0 + 1 < minLength) continue
        // Straight along the band: the least-squares drift of `across` over `along` stays near zero.
        let sa = 0, sc = 0, saa = 0, sac = 0
        for (const i of piece) { const a = f.along(i), x = f.across(i); sa += a; sc += x; saa += a * a; sac += a * x }
        const n = piece.length, spread = saa - sa * sa / n
        if (spread > 0 && Math.abs((sac - sa * sc / n) / spread) > MAX_DRIFT) continue
        // Thickness: the band grows over the bins beside it that are filled along a quarter of its length or more (a
        // wall scanned in several passes). Up to `maxThickness` it is a wall; still filled past that, it is a solid
        // thing (a cabinet, a table scanned solid). Cells a little further out along most of it mean the same.
        const length = a1 - a0 + 1
        const near = (b: number) => {
          let n = 0
          if (b >= 0 && b < f.buckets.length) for (const i of f.buckets[b]) if (!taken[i] && f.along(i) >= a0 && f.along(i) <= a1) n++
          return n
        }
        let lo = bin - 1, hi = bin + 1
        while (hi - lo + 1 < maxThickness && near(lo - 1) >= length / 4) lo--
        while (hi - lo + 1 < maxThickness && near(hi + 1) >= length / 4) hi++
        if (near(lo - 1) >= length / 4 || near(hi + 1) >= length / 4) continue
        if (near(lo - 1) + near(lo - 2) + near(hi + 1) + near(hi + 2) > length / 2) continue
        const wall: number[] = []
        for (let b = Math.max(0, lo); b <= Math.min(f.buckets.length - 1, hi); b++) for (const i of f.buckets[b])
          if (!taken[i] && f.along(i) >= a0 && f.along(i) <= a1) wall.push(i)
        const sides = wall.map(f.across).sort((a, b) => a - b)
        const line = sides[Math.floor(sides.length / 2)]
        for (const i of wall) claim(i)
        const point = (along: number): [number, number] => f.family ? image(line, along) : image(along, line)
        lines.push({ from: point(a0 - 0.5), to: point(a1 + 0.5), halfWidth: (hi - lo + 1) / 2 })
        found++
      }
    }
    angles.push(angle)
    if (!found) break
  }

  // Corners and T-joints: a wall end near a crossing wall moves to the crossing, then on by half a thickness so the
  // two overlap. Only crossings at 20° or more count; near-parallel walls never join.
  const half = thickness / 2
  const segments: WallSegment[] = lines.map(line => {
    const length = Math.hypot(line.to[0] - line.from[0], line.to[1] - line.from[1])
    const d = [(line.to[0] - line.from[0]) / length, (line.to[1] - line.from[1]) / length]
    const ends = [0, length]
    ;([0, 1] as const).forEach(e => {
      let best = snap, target: number | null = null
      for (const other of lines) {
        if (other === line) continue
        const otherLength = Math.hypot(other.to[0] - other.from[0], other.to[1] - other.from[1])
        const o = [(other.to[0] - other.from[0]) / otherLength, (other.to[1] - other.from[1]) / otherLength]
        const sine = d[0] * o[1] - d[1] * o[0]
        if (Math.abs(sine) < MIN_CORNER_SINE) continue
        // Crossing of the two lines: from + λ d = other.from + μ o.
        const wx = other.from[0] - line.from[0], wy = other.from[1] - line.from[1]
        const lambda = (wx * o[1] - wy * o[0]) / sine, mu = (wx * d[1] - wy * d[0]) / sine
        if (mu < -snap || mu > otherLength + snap) continue
        const distance = Math.abs(lambda - ends[e])
        if (distance <= best) { best = distance; target = lambda }
      }
      if (target !== null) ends[e] = e === 0 ? target - half : target + half
    })
    if (ends[1] - ends[0] < minLength / 2) return line
    return { from: [line.from[0] + d[0] * ends[0], line.from[1] + d[1] * ends[0]], to: [line.from[0] + d[0] * ends[1], line.from[1] + d[1] * ends[1]], halfWidth: line.halfWidth }
  })
  const footprints: Footprint[] = segments.map(({ from, to }) => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1])
    const nx = -(to[1] - from[1]) / length * half, ny = (to[0] - from[0]) / length * half
    return [[from[0] - nx, from[1] - ny], [to[0] - nx, to[1] - ny], [to[0] + nx, to[1] + ny], [from[0] + nx, from[1] + ny]]
  })
  const rest = kept
  cells.forEach((cell, i) => { if (!taken[i]) rest[cell] = 1 })
  return { angles, segments, footprints, rest }
}

/**
 * Clears from `mask` (in place) every cell whose centre is within `margin` cells of the scanned edge of a straight wall
 * (its line ± `halfWidth`): the jagged edge of a scanned wall. Returns how many cells it took.
 */
export function absorbNearWalls(mask: Uint8Array, width: number, height: number, segments: WallSegment[], margin: number) {
  let absorbed = 0
  for (const { from, to, halfWidth } of segments) {
    const radius = halfWidth + margin, reach = Math.ceil(radius) + 1
    const dx = to[0] - from[0], dy = to[1] - from[1], length = Math.hypot(dx, dy)
    if (!length) continue
    for (let t = 0; t <= length; t += 0.5) {
      const x = from[0] + dx * t / length, y = from[1] + dy * t / length
      for (let r = Math.floor(y) - reach; r <= Math.floor(y) + reach; r++) for (let c = Math.floor(x) - reach; c <= Math.floor(x) + reach; c++) {
        if (c < 0 || r < 0 || c >= width || r >= height || !mask[r * width + c]) continue
        // Distance from the cell centre to the segment.
        const along = Math.max(0, Math.min(length, ((c + 0.5 - from[0]) * dx + (r + 0.5 - from[1]) * dy) / length))
        if (Math.hypot(c + 0.5 - from[0] - dx * along / length, r + 0.5 - from[1] - dy * along / length) > radius) continue
        mask[r * width + c] = 0
        absorbed++
      }
    }
  }
  return absorbed
}

/** 8-connected clusters of a mask, as lists of cell indices. */
function clustersOf(mask: Uint8Array, width: number, height: number): number[][] {
  const seen = new Uint8Array(mask.length)
  const clusters: number[][] = []
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    const members = [start]
    seen[start] = 1
    for (let k = 0; k < members.length; k++) {
      const x = members[k] % width, y = (members[k] - x) / width
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue
        const next = yy * width + xx
        if (mask[next] && !seen[next]) { seen[next] = 1; members.push(next) }
      }
    }
    clusters.push(members)
  }
  return clusters
}

/** Convex hull (counter-clockwise, monotone chain) of points. */
function hullOf(points: Array<[number, number]>): Array<[number, number]> {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: Array<[number, number]>) => {
    const out: Array<[number, number]> = []
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
    }
    out.pop()
    return out
  }
  return sorted.length < 3 ? sorted : [...half(sorted), ...half([...sorted].reverse())]
}

/** Turn (radians) of the smallest rectangle around the points: always parallel to an edge of their hull. */
function boxAngle(points: Array<[number, number]>): number {
  const hull = hullOf(points)
  let best = 0, bestArea = Infinity
  for (let i = 0; i < hull.length; i++) {
    const [a, b] = [hull[i], hull[(i + 1) % hull.length]]
    if (a[0] === b[0] && a[1] === b[1]) continue
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(angle), s = Math.sin(angle)
    let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity
    for (const [x, y] of hull) {
      const p = x * c + y * s, q = y * c - x * s
      p0 = Math.min(p0, p); p1 = Math.max(p1, p); q0 = Math.min(q0, q); q1 = Math.max(q1, q)
    }
    if ((p1 - p0) * (q1 - q0) < bestArea - 1e-9) { bestArea = (p1 - p0) * (q1 - q0); best = angle }
  }
  return best
}

/**
 * Furniture from the specks of a mask: clusters no bigger than `FURNITURE.speck` across. Specks within `link` of each
 * other form a group; a group of `minSpecks` or more is furniture, drawn as the smallest (turned) rectangle over it,
 * or, when longer than `maxLength` or wider than `tile`, as one such rectangle per tile of the group holding two specks
 * or more. Specks in no such group are dropped. Bigger clusters stay in `rest` as they are.
 */
export function findFurniture(mask: Uint8Array, width: number, height: number, resolution: number) {
  const speck = Math.max(2, Math.round(FURNITURE.speck / resolution)), link = cellsOf(FURNITURE.link, resolution, 3)
  const tile = cellsOf(FURNITURE.tile, resolution, 4), maxLength = cellsOf(FURNITURE.maxLength, resolution, 6)
  const rest = mask.slice()
  const specks: Array<{ cells: number[]; x: number; y: number }> = []
  for (const cells of clustersOf(mask, width, height)) {
    let c0 = Infinity, c1 = -Infinity, r0 = Infinity, r1 = -Infinity, sx = 0, sy = 0
    for (const cell of cells) {
      const c = cell % width, r = (cell - c) / width
      c0 = Math.min(c0, c); c1 = Math.max(c1, c); r0 = Math.min(r0, r); r1 = Math.max(r1, r)
      sx += c + 0.5; sy += r + 0.5
    }
    if (c1 - c0 + 1 > speck || r1 - r0 + 1 > speck) continue
    specks.push({ cells, x: sx / cells.length, y: sy / cells.length })
    for (const cell of cells) rest[cell] = 0
  }
  // Groups: union-find over specks, neighbours looked up in a grid of `link`-sized buckets.
  const parent = specks.map((_, i) => i)
  const root = (i: number): number => parent[i] === i ? i : (parent[i] = root(parent[i]))
  const grid = new Map<string, number[]>()
  specks.forEach((s, i) => {
    const gx = Math.floor(s.x / link), gy = Math.floor(s.y / link)
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const j of grid.get(`${gx + dx},${gy + dy}`) ?? [])
      if (Math.hypot(specks[j].x - s.x, specks[j].y - s.y) <= link) parent[root(i)] = root(j)
    const key = `${gx},${gy}`
    grid.set(key, [...(grid.get(key) ?? []), i])
  })
  const groups = new Map<number, number[]>()
  specks.forEach((_, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), i]))

  const footprints: Footprint[] = []
  let dropped = 0
  const cornersOf = (cells: number[]) => cells.flatMap(cell => {
    const c = cell % width, r = (cell - c) / width
    return [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]] as Array<[number, number]>
  })
  for (const members of groups.values()) {
    if (members.length < FURNITURE.minSpecks) {
      for (const i of members) dropped += specks[i].cells.length
      continue
    }
    const angle = boxAngle(cornersOf(members.flatMap(i => specks[i].cells)))
    const c = Math.cos(angle), s = Math.sin(angle)
    const turn = ([x, y]: [number, number]) => [x * c + y * s, y * c - x * s]
    const back = (p: number, q: number): [number, number] => [p * c - q * s, p * s + q * c]
    const boxOver = (ids: number[]): Footprint => {
      let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity
      for (const corner of cornersOf(ids.flatMap(i => specks[i].cells))) {
        const [p, q] = turn(corner)
        p0 = Math.min(p0, p); p1 = Math.max(p1, p); q0 = Math.min(q0, q); q1 = Math.max(q1, q)
      }
      return [back(p0, q0), back(p1, q0), back(p1, q1), back(p0, q1)]
    }
    const whole = boxOver(members)
    const [p0, q0] = turn(whole[0]), [p1, q1] = turn(whole[2])
    const long = Math.max(p1 - p0, q1 - q0), short = Math.min(p1 - p0, q1 - q0)
    if (long <= maxLength && short <= tile) { footprints.push(whole); continue }
    // A bigger group (rows of desks): one box per tile of the group that holds two specks or more.
    const tiles = new Map<string, number[]>()
    for (const i of members) {
      const [p, q] = turn([specks[i].x, specks[i].y])
      const key = `${Math.floor((p - p0) / tile)},${Math.floor((q - q0) / tile)}`
      tiles.set(key, [...(tiles.get(key) ?? []), i])
    }
    for (const ids of tiles.values()) {
      if (ids.length >= 2) footprints.push(boxOver(ids))
      else for (const i of ids) dropped += specks[i].cells.length
    }
  }
  return { footprints, rest, dropped }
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

/** Image corners around a cell rectangle: top-left, top-right, bottom-right, bottom-left (image rows grow downward). */
export const rectFootprint = ({ c0, r0, c1, r1 }: CellRect): Footprint => [[c0, r0], [c1 + 1, r0], [c1 + 1, r1 + 1], [c0, r1 + 1]]

/** Walls: 8 corners per footprint, its top and four sides (the bottom is never seen). No normals: glTF asks for flat ones. */
export function wallGeometry(grid: GridGeometry, walls: Array<CellRect | Footprint>, wallHeight: number): BufferGeometry {
  const positions: number[] = []
  const index: number[] = []
  const up = new Vector3(0, 1, 0)
  for (const wall of walls) {
    const base = positions.length / 3
    const ring = Array.isArray(wall) ? wall : rectFootprint(wall)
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
  const closed = cleanMask(raw, width, height, { closeCells: options.closeCells, minClusterCells: 0 }).mask
  const { mask, dropped } = cleanMask(closed, width, height, { closeCells: 0, minClusterCells: options.minClusterCells })
  let footprints: Footprint[] = []
  let furniture: Footprint[] = []
  let left = mask
  let droppedCells = dropped
  if (options.straighten) {
    const straight = straightenWalls(mask, width, raster.resolution)
    footprints = straight.footprints
    left = straight.rest
    // The small clusters dropped above may be legs; the furniture step decides.
    if (options.furniture) { left = left.map((value, i) => value | (closed[i] & (mask[i] ^ 1))); droppedCells = 0 }
    absorbNearWalls(left, width, height, straight.segments, cellsOf(STRAIGHT_WALL.absorb, raster.resolution, 2))
  } else if (options.furniture) { left = closed.slice(); droppedCells = 0 }
  if (options.furniture) {
    const found = findFurniture(left, width, height, raster.resolution)
    furniture = found.footprints
    left = found.rest
    droppedCells += found.dropped
  }
  if (options.straighten || options.furniture) {
    // What a straight wall or the furniture did not take: bits below the cluster size are scan noise.
    const cleaned = cleanMask(left, width, height, { closeCells: 0, minClusterCells: options.minClusterCells })
    left = cleaned.mask
    if (options.furniture) droppedCells += cleaned.dropped
  }
  const rects = mergeRectangles(left, width, height)
  const boxes = footprints.length + rects.length + furniture.length
  if (!boxes) throw new ScanModelError('Bản quét không có tường nào để dựng mô hình 3D.')
  if (boxes > MAX_SCAN_MODEL_BOXES) throw new ScanModelError('Bản quét quá nhiễu để dựng mô hình 3D. Hãy quét lại hoặc dọn bản đồ trước.')
  const scene = new Group()
  scene.name = 'Scan model'
  const floor = floorGeometry(raster)
  if (floor) {
    const mesh = new Mesh(floor, new MeshStandardMaterial({ name: 'Scan floor', color: '#eef2f6', roughness: 0.95 }))
    mesh.name = 'ScanFloor'
    scene.add(mesh)
  }
  const walls = new Mesh(wallGeometry(raster, [...footprints, ...rects], options.wallHeight), new MeshStandardMaterial({ name: 'Scan walls', color: '#b8c4d2', roughness: 0.85 }))
  walls.name = 'ScanWalls'
  scene.add(walls)
  if (furniture.length) {
    const tableHeight = Math.min(FURNITURE.height, options.wallHeight)
    const mesh = new Mesh(wallGeometry(raster, furniture, tableHeight), new MeshStandardMaterial({ name: 'Scan furniture', color: '#c8b49a', roughness: 0.9 }))
    mesh.name = 'ScanFurniture'
    scene.add(mesh)
  }
  let wallCells = 0
  for (const value of mask) wallCells += value
  return { scene, stats: { wallCells, droppedCells, straightWalls: footprints.length, furniture: furniture.length, boxes, triangles: boxes * 10 + (floor ? 2 : 0) } }
}

/** Binary glTF of the model, through three's own exporter (no new dependency). */
export async function exportScanModelGlb(scene: Group): Promise<ArrayBuffer> {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
  const result = await new GLTFExporter().parseAsync(scene, { binary: true })
  if (!(result instanceof ArrayBuffer)) throw new ScanModelError('Không xuất được tệp .glb.')
  return result
}
