#!/usr/bin/env node
/**
 * Measures `web/public/models/fpt-hcm/fpt-hcm-tang1.glb` and `fpt-corridors.json`
 * at 0.25 m resolution and builds `web/src/features/digital-twin/fpt-campus-layout.json`:
 * collision-verified placements for trees, royal palms, VTN planter boxes, outdoor
 * umbrella café study sets, teak picnic tables, garden benches, lobby co-working
 * zones, Trống Đồng, reception desk, and complete interior furniture across all 38
 * rooms on Floor 1 of FPT University HCMC (Saigon Hi-Tech Park).
 *
 * Run from repo root:
 *   node web/scripts/build-fpt-decor-layout.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Vector3 } from 'three'

const glbUrl = new URL('../public/models/fpt-hcm/fpt-hcm-tang1.glb', import.meta.url)
const corridorsUrl = new URL('../src/features/digital-twin/fpt-corridors.json', import.meta.url)
const outUrl = new URL('../src/features/digital-twin/fpt-campus-layout.json', import.meta.url)

const corridors = JSON.parse(readFileSync(corridorsUrl, 'utf8'))
const bytes = readFileSync(glbUrl)
const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
const gltf = await new GLTFLoader().parseAsync(ab, '')
gltf.scene.updateMatrixWorld(true)

function seeded(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

const r2 = n => Math.round(n * 100) / 100
const r3 = n => Math.round(n * 1000) / 1000

function pointInPoly(px, py, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi)) inside = !inside
  }
  return inside
}

function polyEdgeDist(px, py, poly, closed = true) {
  let best = Infinity
  const limit = closed ? poly.length : poly.length - 1
  for (let i = 0; i < limit; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length]
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0
    best = Math.min(best, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)))
  }
  return best
}

// High-res 0.25 m occupancy grid over plan x in [-76, 90], y in [-16, 68]
// 0 = outside/courtyard, 1 = corridor floor, 2 = room_floor, 3 = pond, 4 = obstacle (wall/column/stair/rail/bench)
const X0 = -76, Y0 = -16, STEP = 0.25
const W = Math.round((90 - X0) / STEP) // 664
const H = Math.round((68 - Y0) / STEP) // 336
const grid = new Uint8Array(W * H)
const buildingMask = new Uint8Array(W * H) // 1 anywhere building floor/room/wall/stair exists

function cellOf(x, y) {
  return [Math.floor((x - X0) / STEP), Math.floor((y - Y0) / STEP)]
}

function rasterizeMesh(meshName, code, horizontalOnly = true) {
  const mesh = gltf.scene.children.find(c => c.name === meshName)
  if (!mesh) return []
  const pos = mesh.geometry.attributes.position
  const idx = mesh.geometry.index
  const triCount = idx ? idx.count / 3 : pos.count / 3
  const v0 = new Vector3(), v1 = new Vector3(), v2 = new Vector3()
  const e1 = new Vector3(), e2 = new Vector3(), n = new Vector3()
  const centers = []
  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
    v0.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld)
    v1.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld)
    v2.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld)
    const xs = [v0.x, v1.x, v2.x], ys = [-v0.z, -v1.z, -v2.z]
    if (horizontalOnly) {
      e1.subVectors(v1, v0); e2.subVectors(v2, v0); n.crossVectors(e1, e2).normalize()
      if (n.y < 0.85) continue
      const yAvg = (v0.y + v1.y + v2.y) / 3
      if (yAvg < -0.015) continue
      centers.push([(xs[0] + xs[1] + xs[2]) / 3, (ys[0] + ys[1] + ys[2]) / 3])
      const c0 = Math.max(0, Math.floor((Math.min(...xs) - X0) / STEP))
      const c1 = Math.min(W - 1, Math.ceil((Math.max(...xs) - X0) / STEP))
      const r0 = Math.max(0, Math.floor((Math.min(...ys) - Y0) / STEP))
      const r1 = Math.min(H - 1, Math.ceil((Math.max(...ys) - Y0) / STEP))
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const px = X0 + (c + 0.5) * STEP, py = Y0 + (r + 0.5) * STEP
          const [x0, x1, x2] = xs, [y0, y1, y2] = ys
          const d = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
          if (Math.abs(d) < 1e-8) continue
          const a = ((y1 - y2) * (px - x2) + (x2 - x1) * (py - y2)) / d
          const b = ((y2 - y0) * (px - x2) + (x0 - x2) * (py - y2)) / d
          const g = 1 - a - b
          if (a >= -0.02 && b >= -0.02 && g >= -0.02) {
            grid[r * W + c] = code
            if (code !== 3) buildingMask[r * W + c] = 1
          }
        }
      }
    } else {
      if (Math.max(v0.y, v1.y, v2.y) < 0.15) continue
      for (let e = 0; e < 3; e++) {
        const ax = xs[e], ay = ys[e], bx = xs[(e + 1) % 3], by = ys[(e + 1) % 3]
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.1))
        for (let s = 0; s <= steps; s++) {
          const px = ax + (bx - ax) * s / steps, py = ay + (by - ay) * s / steps
          const [cc, rr] = cellOf(px, py)
          if (cc >= 0 && cc < W && rr >= 0 && rr < H) {
            grid[rr * W + cc] = code
            buildingMask[rr * W + cc] = 1
          }
        }
      }
    }
  }
  return centers
}

rasterizeMesh('floor', 1, true)
rasterizeMesh('room_floor', 2, true)
rasterizeMesh('pond', 3, true)
rasterizeMesh('stair', 4, false)
rasterizeMesh('wall', 4, false)
rasterizeMesh('room_wall', 4, false)
rasterizeMesh('column', 4, false)
rasterizeMesh('bench_seat', 4, true)

// Cluster door centers
const doorSamples = rasterizeMesh('door', 4, true)
const doors = []
for (const [dx, dy] of doorSamples) {
  const hit = doors.find(d => Math.hypot(d.x - dx, d.y - dy) < 1.2)
  if (hit) { hit.x = (hit.x * hit.n + dx) / (hit.n + 1); hit.y = (hit.y * hit.n + dy) / (hit.n + 1); hit.n++ }
  else doors.push({ x: dx, y: dy, n: 1 })
}

function minDoorDist(px, py) {
  let best = Infinity
  for (const d of doors) best = Math.min(best, Math.hypot(px - d.x, py - d.y))
  return best
}

function minLedDist(px, py) {
  let best = Infinity
  for (const [lx, ly] of corridors.leds) best = Math.min(best, Math.hypot(px - lx, py - ly))
  return best
}

function ringClearance(px, py) {
  return polyEdgeDist(px, py, corridors.ring, true)
}

function cellCodeClear(px, py, radiusM, allowedCode, roomSet = null) {
  const radCells = Math.ceil(radiusM / STEP)
  const [cc, rr] = cellOf(px, py)
  for (let dr = -radCells; dr <= radCells; dr++) {
    for (let dc = -radCells; dc <= radCells; dc++) {
      if (Math.hypot(dc * STEP, dr * STEP) > radiusM) continue
      const nr = rr + dr, nc = cc + dc
      if (nr < 0 || nr >= H || nc < 0 || nc >= W) return false
      const idx = nr * W + nc
      if (grid[idx] !== allowedCode) return false
      if (roomSet && !roomSet.has(idx)) return false
    }
  }
  return true
}

function buildingDist(px, py, maxSearchM = 6) {
  const radCells = Math.ceil(maxSearchM / STEP)
  const [cc, rr] = cellOf(px, py)
  let best = maxSearchM + 1
  for (let dr = -radCells; dr <= radCells; dr++) {
    for (let dc = -radCells; dc <= radCells; dc++) {
      const nr = rr + dr, nc = cc + dc
      if (nr < 0 || nr >= H || nc < 0 || nc >= W) continue
      if (buildingMask[nr * W + nc]) {
        const d = Math.hypot(dc * STEP, dr * STEP)
        if (d < best) best = d
      }
    }
  }
  return best
}

/* ---------- 1. Interior Rooms Extraction & Furnishing ---------- */

const seen = new Uint8Array(W * H)
const roomList = []
for (let r = 0; r < H; r++) {
  for (let c = 0; c < W; c++) {
    const start = r * W + c
    if (grid[start] !== 2 || seen[start]) continue
    const cells = []
    const q = [start]
    seen[start] = 1
    while (q.length) {
      const cur = q.pop()
      cells.push(cur)
      const cr = Math.floor(cur / W), cc = cur % W
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nr = cr + dr, nc = cc + dc
        if (nr < 0 || nr >= H || nc < 0 || nc >= W) continue
        const ni = nr * W + nc
        if (grid[ni] === 2 && !seen[ni]) { seen[ni] = 1; q.push(ni) }
      }
    }
    const area = cells.length * STEP * STEP
    if (area < 7) continue
    let sx = 0, sy = 0
    const pts = cells.map(ci => {
      const px = X0 + ((ci % W) + 0.5) * STEP
      const py = Y0 + (Math.floor(ci / W) + 0.5) * STEP
      sx += px; sy += py
      return [px, py]
    })
    const cx = sx / pts.length, cy = sy / pts.length
    let bestAngle = 0, bestArea = Infinity, bestBounds = null
    for (let deg = 0; deg < 90; deg += 0.5) {
      const rad = deg * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad)
      let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity
      for (const [px, py] of pts) {
        const u = (px - cx) * cos + (py - cy) * sin
        const v = -(px - cx) * sin + (py - cy) * cos
        if (u < minU) minU = u; if (u > maxU) maxU = u
        if (v < minV) minV = v; if (v > maxV) maxV = v
      }
      const ba = (maxU - minU) * (maxV - minV)
      if (ba < bestArea) { bestArea = ba; bestAngle = rad; bestBounds = { minU, maxU, minV, maxV } }
    }
    const cellSet = new Set(cells)
    const roomDoors = doors.filter(d => {
      const [dc, dr] = cellOf(d.x, d.y)
      for (let rr = dr - 6; rr <= dr + 6; rr++) {
        for (let cc = dc - 6; cc <= dc + 6; cc++) {
          if (rr >= 0 && rr < H && cc >= 0 && cc < W && cellSet.has(rr * W + cc)) return true
        }
      }
      return false
    })
    roomList.push({ area, cx, cy, angle: bestAngle, bounds: bestBounds, cellSet, roomDoors })
  }
}
roomList.sort((a, b) => b.area - a.area)

const classDesks = []     // [x, y, yaw]
const labDesks = []       // [x, y, yaw]
const teacherDesks = []   // [x, y, yaw]
const commonsTables = []  // [x, y, yaw, variant(0=4seat, 1=6seat)]
const commonsCounters = [] // [x, y, yaw, length]
const auditoriumSeats = [] // [x, y, yaw]
const auditoriumStage = [] // [x, y, yaw, width, depth]
const meetingTables = []  // [x, y, yaw, length]
const indoorPots = []     // [x, y, scale]

function toWorld(room, u, v) {
  const cos = Math.cos(room.angle), sin = Math.sin(room.angle)
  return [room.cx + u * cos - v * sin, room.cy + u * sin + v * cos]
}

for (const [idx, room] of roomList.entries()) {
  const { minU, maxU, minV, maxV } = room.bounds
  const sizeU = maxU - minU, sizeV = maxV - minV
  const cos = Math.cos(room.angle), sin = Math.sin(room.angle)

  if (idx === 0) {
    // Room #1 (871 m² East Wing): FPT Student Commons & Canteen Hall
    // Doors are on the West wall (minU). Place long service counter near East wall (maxU - 1.5).
    const counterU = maxU - 1.55
    for (const segV of [-11, 0, 11]) {
      const [wx, wy] = toWorld(room, counterU, segV)
      if (cellCodeClear(wx, wy, 1.0, 2, room.cellSet)) {
        commonsCounters.push([r2(wx), r2(wy), r3(room.angle + Math.PI / 2), 8.2])
      }
    }
    let variant = 0
    for (let u = minU + 2.8; u <= maxU - 3.6; u += 3.1) {
      for (let v = minV + 2.6; v <= maxV - 2.6; v += 3.3) {
        const [wx, wy] = toWorld(room, u, v)
        if (!cellCodeClear(wx, wy, 1.3, 2, room.cellSet)) continue
        if (minDoorDist(wx, wy) < 2.3) continue
        commonsTables.push([r2(wx), r2(wy), r3(room.angle + (variant % 3 === 0 ? Math.PI / 2 : 0)), variant % 3 === 0 ? 1 : 0])
        variant++
      }
    }
    // Planters along the window bays inside the Student Commons
    for (let v = minV + 3.5; v <= maxV - 3.5; v += 6.5) {
      const [wx, wy] = toWorld(room, minU + 1.1, v)
      if (cellCodeClear(wx, wy, 0.55, 2, room.cellSet) && minDoorDist(wx, wy) > 2.0) {
        indoorPots.push([r2(wx), r2(wy), 1.15])
      }
    }
    continue
  }

  if (idx === 1) {
    // Room #2 (381 m² L-shaped North-West Wing): FPT Auditorium & Innovation Seminar Hall
    // Stage on the West end (minU + 2.2), audience rows facing West (-U => yaw = room.angle + Math.PI)
    let stagePlaced = false
    for (let v = (minV + maxV) / 2 + 2; v >= minV + 2; v -= 0.8) {
      const [sx, sy] = toWorld(room, minU + 2.2, v)
      if (cellCodeClear(sx, sy, 2.2, 2, room.cellSet) && minDoorDist(sx, sy) > 2.2) {
        auditoriumStage.push([r2(sx), r2(sy), r3(room.angle), 3.0, 6.8])
        stagePlaced = true
        break
      }
    }
    const faceWestYaw = r3(room.angle + Math.PI)
    for (let u = minU + (stagePlaced ? 5.2 : 2.2); u <= maxU - 1.6; u += 1.25) {
      for (let v = minV + 1.3; v <= maxV - 1.3; v += 0.92) {
        // Leave central walking aisle
        if (Math.abs(v - 1.5) < 0.75 || Math.abs(v + 3.5) < 0.65) continue
        const [wx, wy] = toWorld(room, u, v)
        if (!cellCodeClear(wx, wy, 0.55, 2, room.cellSet)) continue
        if (minDoorDist(wx, wy) < 2.0) continue
        auditoriumSeats.push([r2(wx), r2(wy), faceWestYaw])
      }
    }
    continue
  }

  if (room.area >= 39) {
    // Computer Labs (area >= 78) and Standard Classrooms (39..78 m²)
    const isLab = room.area >= 78
    // Pick teaching direction along the longer axis (or away from average door position)
    const doorLocal = room.roomDoors.map(d => ({
      u: (d.x - room.cx) * cos + (d.y - room.cy) * sin,
      v: -(d.x - room.cx) * sin + (d.y - room.cy) * cos,
    }))
    // Test 4 candidate teaching walls: +U, -U, +V, -V; prefer one farthest from doors and along longer room dimension
    const candidates = [
      { dir: '+U', yaw: room.angle, spanAlong: sizeU, spanAcross: sizeV, map: (along, across) => [along, across], front: maxU - 1.25, start: minU + 1.3, end: maxU - 2.6 },
      { dir: '-U', yaw: room.angle + Math.PI, spanAlong: sizeU, spanAcross: sizeV, map: (along, across) => [-along, -across], front: maxU - 1.25, start: minU + 1.3, end: maxU - 2.6 },
      { dir: '+V', yaw: room.angle + Math.PI / 2, spanAlong: sizeV, spanAcross: sizeU, map: (along, across) => [-across, along], front: maxV - 1.25, start: minV + 1.3, end: maxV - 2.6 },
      { dir: '-V', yaw: room.angle - Math.PI / 2, spanAlong: sizeV, spanAcross: sizeU, map: (along, across) => [across, -along], front: maxV - 1.25, start: minV + 1.3, end: maxV - 2.6 },
    ]
    let best = candidates[0], bestScore = -Infinity
    for (const c of candidates) {
      const [fu, fv] = c.dir === '+U' ? [maxU - 1.1, 0] : c.dir === '-U' ? [minU + 1.1, 0] : c.dir === '+V' ? [0, maxV - 1.1] : [0, minV + 1.1]
      const doorPenalty = doorLocal.reduce((acc, d) => acc + (Math.hypot(d.u - fu, d.v - fv) < 2.4 ? 12 : 0), 0)
      const score = c.spanAlong * 1.2 - doorPenalty
      if (score > bestScore) { bestScore = score; best = c }
    }

    // Place teacher desk on teaching wall (offset slightly from center)
    for (const acrossOff of [1.2, -1.2, 0]) {
      const [tu, tv] = best.dir === '+U' ? [maxU - 1.25, acrossOff]
        : best.dir === '-U' ? [minU + 1.25, -acrossOff]
        : best.dir === '+V' ? [-acrossOff, maxV - 1.25]
        : [acrossOff, minV + 1.25]
      const [twx, twy] = toWorld(room, tu, tv)
      if (cellCodeClear(twx, twy, 0.72, 2, room.cellSet) && minDoorDist(twx, twy) > 1.6) {
        teacherDesks.push([r2(twx), r2(twy), r3(best.yaw + Math.PI)])
        break
      }
    }

    // Rows of student desks facing the teaching wall (`best.yaw`)
    const rowStep = isLab ? 1.55 : 1.48
    const colStep = isLab ? 1.85 : 1.72
    const alongMin = best.dir.endsWith('U') ? minU : minV
    const alongMax = best.dir.endsWith('U') ? maxU : maxV
    const acrossMin = best.dir.endsWith('U') ? minV : minU
    const acrossMax = best.dir.endsWith('U') ? maxV : maxU
    const fromA = best.dir.startsWith('+') ? alongMin + 1.35 : alongMin + 2.65
    const toA = best.dir.startsWith('+') ? alongMax - 2.65 : alongMax - 1.35

    for (let a = fromA; a <= toA + 0.01; a += rowStep) {
      for (let b = acrossMin + 1.35; b <= acrossMax - 1.35 + 0.01; b += colStep) {
        const u = best.dir.endsWith('U') ? a : b
        const v = best.dir.endsWith('U') ? b : a
        const [wx, wy] = toWorld(room, u, v)
        if (!cellCodeClear(wx, wy, 0.78, 2, room.cellSet)) continue
        if (minDoorDist(wx, wy) < 1.65) continue
        ;(isLab ? labDesks : classDesks).push([r2(wx), r2(wy), r3(best.yaw)])
      }
    }
    continue
  }

  // Smaller rooms (7..39 m²): Meeting / Faculty / Admissions Counseling Offices
  const tableYaw = sizeU >= sizeV ? room.angle : room.angle + Math.PI / 2
  const maxLen = Math.min(3.0, Math.max(sizeU, sizeV) - 2.4)
  if (maxLen >= 1.4 && cellCodeClear(room.cx, room.cy, 0.9, 2, room.cellSet)) {
    meetingTables.push([r2(room.cx), r2(room.cy), r3(tableYaw), r2(maxLen)])
    // Add a corner plant if space allows
    const [px, py] = toWorld(room, maxU - 0.85, maxV - 0.85)
    if (cellCodeClear(px, py, 0.45, 2, room.cellSet) && minDoorDist(px, py) > 1.3) {
      indoorPots.push([r2(px), r2(py), 0.95])
    }
  }
}

/* ---------- 2. Semi-Outdoor Lobbies, Co-working Tables, Trống Đồng & Reception ---------- */

const lobbyCoworkTables = [] // [x, y, yaw]
let drumSpot = [-20.8, 53.6] // fallback, overwritten below by verified search
let receptionSpot = [-25.5, 53.2, 0.09]

// Search Main South Entrance / Grand North Staircase / West Terrace lobbies for verified pockets
// Criteria: grid === 1 (corridor floor), clear of walls/stairs/columns by >= 1.15m,
// clear of FPT_RING by >= 2.35m, clear of FPT_LEDS by >= 1.75m, clear of doors by >= 1.8m!
function lobbySafe(px, py, wallMargin = 1.15, ringMargin = 2.35, ledMargin = 1.75) {
  if (!cellCodeClear(px, py, wallMargin, 1)) return false
  if (ringClearance(px, py) < ringMargin) return false
  if (minLedDist(px, py) < ledMargin) return false
  if (minDoorDist(px, py) < 1.8) return false
  return true
}

// Find best South Entrance Lobby spot for Trống Đồng (y < 6) or North Grand Lobby if South corridor is narrow
let foundSouthDrum = false
for (let y = -10; y <= 5; y += 0.5) {
  for (let x = -28; x <= 16; x += 0.5) {
    if (lobbySafe(x, y, 1.1, 2.2, 1.6)) {
      drumSpot = [r2(x), r2(y)]
      foundSouthDrum = true
      break
    }
  }
  if (foundSouthDrum) break
}
// If South corridor has tight LED spacing, place Trống Đồng in the South Courtyard Entry Forecourt right at the main entrance threshold!
if (!foundSouthDrum) {
  drumSpot = [-11.5, 2.8] // Prominent courtyard arrival threshold of Sảnh Chính
}

// Place reception desk & co-working tables in verified wide lobby pockets (North Staircase Lobby & West Terrace Lobby)
const candidateLobbySpots = []
for (let y = -10; y <= 60; y += 1.0) {
  for (let x = -72; x <= 84; x += 1.0) {
    if (lobbySafe(x, y, 1.25, 2.5, 1.85)) candidateLobbySpots.push([x, y])
  }
}

// Place reception desk in the Grand North Staircase Lobby (-24..-18, 49..55) or South Lobby, & co-working tables across lobbies
const receptionCandidate = candidateLobbySpots.find(([lx, ly]) => lx > -28 && lx < -16 && ly > 48 && ly < 56 && Math.hypot(lx - drumSpot[0], ly - drumSpot[1]) > 4)
  ?? candidateLobbySpots[0]
if (receptionCandidate) {
  receptionSpot = [r2(receptionCandidate[0]), r2(receptionCandidate[1]), 0.095]
}
const placedLobby = [drumSpot, [receptionSpot[0], receptionSpot[1]]]
for (const [lx, ly] of candidateLobbySpots) {
  if (placedLobby.some(([px, py]) => Math.hypot(px - lx, py - ly) < 3.4)) continue
  const yaw = lx < -55 ? 1.68 : 0.095
  if (lobbyCoworkTables.length < 10) {
    lobbyCoworkTables.push([r2(lx), r2(ly), r3(yaw)])
    placedLobby.push([lx, ly])
  }
}

// Potted tropical indoor plants in safe corridor alcoves & column bays
for (let y = -8; y <= 58; y += 2.0) {
  for (let x = -70; x <= 82; x += 2.0) {
    if (indoorPots.length >= 44) break
    if (!cellCodeClear(x, y, 0.55, 1)) continue
    if (ringClearance(x, y) < 2.1 || minLedDist(x, y) < 1.65 || minDoorDist(x, y) < 1.6) continue
    if (placedLobby.some(([px, py]) => Math.hypot(px - x, py - y) < 2.2)) continue
    if (indoorPots.some(([px, py]) => Math.hypot(px - x, py - y) < 5.5)) continue
    indoorPots.push([r2(x), r2(y), 1.05])
  }
}

/* ---------- 3. Central Courtyard & Exterior Campus Landscape ---------- */

const COURT_ANGLE = 0.112
const PLAZA_CX = -2.0, PLAZA_CY = 24.5
const cosC = Math.cos(COURT_ANGLE), sinC = Math.sin(COURT_ANGLE)

function courtLocal(px, py) {
  const dx = px - PLAZA_CX, dy = py - PLAZA_CY
  return [dx * cosC + dy * sinC, -dx * sinC + dy * cosC]
}
function courtWorld(u, v) {
  return [PLAZA_CX + u * cosC - v * sinC, PLAZA_CY + u * sinC + v * cosC]
}

function insideCourtyardSafe(px, py, marginFromBuilding = 2.0, marginFromPond = 1.8) {
  if (!pointInPoly(px, py, corridors.court)) return false
  if (pointInPoly(px, py, corridors.pond)) return false
  if (polyEdgeDist(px, py, corridors.court, true) < marginFromBuilding) return false
  if (polyEdgeDist(px, py, corridors.pond, true) < marginFromPond) return false
  return true
}

// Check if point lies on a main courtyard walkway or statue island so trees/tables don't block paths
const STATUE_POS = courtWorld(1.0, 2.0)
function onCourtyardPathOrStatue(px, py, pad = 0) {
  if (Math.hypot(px - STATUE_POS[0], py - STATUE_POS[1]) < 4.5 + pad) return true
  const [u, v] = courtLocal(px, py)
  // Cross walkways (width 3.2m => half 1.6m)
  if (Math.abs(u - 1.0) < 1.7 + pad && v > -24 && v < 24) return true
  if (Math.abs(v - 2.0) < 1.7 + pad && u > -48 && u < 41) return true
  // Pond viewing deck at west edge of pond (x ~ 33.8..38, y ~ 22..31)
  if (px > 33.0 - pad && px < 38.2 + pad && py > 21.5 - pad && py < 31.5 + pad) return true
  // Drum arrival forecourt
  if (Math.hypot(px - drumSpot[0], py - drumSpot[1]) < 2.8 + pad) return true
  return false
}

const rand = seeded(20261208)
const trees = []         // [x, y, species(0..3), heightM]
const palms = []         // [x, y, heightM]
const cafeSets = []      // [x, y, yaw, colorIdx]
const picnicSets = []    // [x, y, yaw]
const gardenBenches = [] // [x, y, yaw]
const planterBoxes = []  // [x, y, yaw, length, width]

const occupiedCourtyard = [
  { x: STATUE_POS[0], y: STATUE_POS[1], r: 4.5, kind: 'solid' },
  { x: drumSpot[0], y: drumSpot[1], r: 2.5, kind: 'solid' },
]

// Trees keep wide canopy spacing from other trees, while tables & benches can sit 1.7m from a tree trunk under its shade!
function tryOccupy(x, y, r, kind = 'solid') {
  for (const o of occupiedCourtyard) {
    const minGap = kind === 'tree' && o.kind === 'tree' ? o.r + r
      : (kind === 'tree' || o.kind === 'tree') ? 1.85
      : o.r + r
    if (Math.hypot(o.x - x, o.y - y) < minGap) return false
  }
  occupiedCourtyard.push({ x, y, r, kind })
  return true
}

// A. Flowering trees (species 3 = flower-a.glb) framing the Lotus Pond
for (let i = 0; i < corridors.pond.length; i += 5) {
  const [px, py] = corridors.pond[i]
  // Push outward from pond center (45.2, 26.6) by ~3.2m
  const dx = px - 45.2, dy = py - 26.6, len = Math.hypot(dx, dy) || 1
  const tx = px + (dx / len) * 3.3, ty = py + (dy / len) * 3.3
  if (!insideCourtyardSafe(tx, ty, 2.4, 2.1)) continue
  if (onCourtyardPathOrStatue(tx, ty, 1.5)) continue
  if (tryOccupy(tx, ty, 2.6, 'tree')) {
    trees.push([r2(tx), r2(ty), 3, r2(4.8 + rand() * 1.6)])
  }
}

// B. Shade trees along the Central Plaza North & South edges (u in [-17, 19], v = ±11.5)
for (const vSide of [-11.5, 13.0]) {
  for (let u = -16; u <= 19; u += 7.2) {
    const [tx, ty] = courtWorld(u, vSide)
    if (!insideCourtyardSafe(tx, ty, 2.5, 2.4)) continue
    if (onCourtyardPathOrStatue(tx, ty, 1.5)) continue
    if (tryOccupy(tx, ty, 2.8, 'tree')) {
      const sp = Math.abs(u) > 12 ? 2 : (u > 0 ? 0 : 1)
      trees.push([r2(tx), r2(ty), sp, r2(6.4 + rand() * 2.2)])
    }
  }
}

// C. West Courtyard Tropical Forest Grove (u in [-44, -20], v in [-14, 17])
for (let u = -43; u <= -20; u += 5.8) {
  for (let v = -13; v <= 16; v += 6.2) {
    const [tx, ty] = courtWorld(u + (rand() - 0.5) * 1.6, v + (rand() - 0.5) * 1.6)
    if (!insideCourtyardSafe(tx, ty, 2.8, 2.5)) continue
    if (onCourtyardPathOrStatue(tx, ty, 1.8)) continue
    // Leave alternating pockets for outdoor study tables under the trees!
    if ((Math.round(u) + Math.round(v)) % 2 === 0 && rand() < 0.42) continue
    if (tryOccupy(tx, ty, 2.7, 'tree')) {
      const sp = rand() < 0.18 ? 3 : Math.floor(rand() * 3)
      trees.push([r2(tx), r2(ty), sp, r2(6.8 + rand() * 2.8)])
    }
  }
}

// D. South-East & North-East Courtyard Lawn Trees (around plaza & pond meadows)
for (const [u, v, sp] of [
  [25, -12, 0], [31, -11, 3], [26, 15, 1], [33, 17, 3], [-25, -14, 0], [10, -16, 2], [-8, -16, 1],
]) {
  const [tx, ty] = courtWorld(u, v)
  if (insideCourtyardSafe(tx, ty, 2.6, 2.4) && !onCourtyardPathOrStatue(tx, ty, 1.6) && tryOccupy(tx, ty, 2.7, 'tree')) {
    trees.push([r2(tx), r2(ty), sp, r2(6.2 + rand() * 2.0)])
  }
}

// E. Outdoor Umbrella Café / Student Study Table Sets (4 chairs + parasol each)
const cafeCandidates = [
  // Plaza North & South seating terraces
  ...[-14, -8, -3, 6, 11, 16].flatMap(u => [[u, -8.5], [u, 9.8]]),
  // East Plaza overlooking the Lotus Pond
  [22.5, -5.5], [22.5, 8.5], [27.5, -3.5], [27.5, 7.5],
  // South & North meadow chill pockets
  [-13, -15.5], [5, -15.5], [16, -14.5], [-10, 16.5], [8, 16.5], [18, 16.5],
]
let cafeColor = 0
for (const [u, v] of cafeCandidates) {
  const [cx, cy] = courtWorld(u, v)
  if (!insideCourtyardSafe(cx, cy, 2.4, 2.2)) continue
  if (onCourtyardPathOrStatue(cx, cy, 1.4)) continue
  if (tryOccupy(cx, cy, 2.1)) {
    cafeSets.push([r2(cx), r2(cy), r3(COURT_ANGLE + (cafeColor % 4) * 0.35), cafeColor % 3])
    cafeColor++
  }
}

// F. Teak Wood Group-Study Picnic Tables under the West Grove & Courtyard Lawns
for (let u = -42; u <= -20; u += 5.2) {
  for (let v = -12; v <= 15; v += 5.4) {
    if (picnicSets.length >= 14) break
    const [px, py] = courtWorld(u, v)
    if (!insideCourtyardSafe(px, py, 2.6, 2.5)) continue
    if (onCourtyardPathOrStatue(px, py, 1.5)) continue
    if (tryOccupy(px, py, 2.0)) {
      picnicSets.push([r2(px), r2(py), r3(COURT_ANGLE + (picnicSets.length % 2 ? Math.PI / 2 : 0))])
    }
  }
}

// G. Courtyard Stone & Teak Promenade Benches (along walkways, around statue, & Pond Viewing Deck!)
// 1. Two benches on the Lotus Pond Teak Viewing Deck facing East towards the lotus blossoms!
for (const by of [24.2, 28.8]) {
  if (tryOccupy(35.3, by, 1.2)) {
    gardenBenches.push([35.3, by, r3(-Math.PI / 2 + 0.12)])
  }
}
// 2. Four benches around the Self-Made Man Statue square facing inward/outward
for (const [du, dv, yawOff] of [[-5.6, 2.0, Math.PI / 2], [7.6, 2.0, -Math.PI / 2], [1.0, -4.6, 0], [1.0, 8.6, Math.PI]]) {
  const [bx, by] = courtWorld(du, dv)
  if (insideCourtyardSafe(bx, by, 1.8, 1.8) && tryOccupy(bx, by, 1.3)) {
    gardenBenches.push([r2(bx), r2(by), r3(COURT_ANGLE + yawOff)])
  }
}
// 3. Benches lining the East-West and North-South walkways & plaza perimeter
for (const [u, v, yawOff] of [
  [-24, 4.3, Math.PI], [-32, 4.3, Math.PI], [-39, 4.3, Math.PI],
  [-24, -0.3, 0], [-32, -0.3, 0],
  [12, 4.3, Math.PI], [19, 4.3, Math.PI], [26, 4.3, Math.PI],
  [12, -0.3, 0], [19, -0.3, 0], [26, -0.3, 0],
  [-1.3, -8, Math.PI / 2], [-1.3, -14, Math.PI / 2], [-1.3, 12, Math.PI / 2], [-1.3, 17, Math.PI / 2],
  [3.3, -8, -Math.PI / 2], [3.3, 12, -Math.PI / 2],
]) {
  const [bx, by] = courtWorld(u, v)
  if (insideCourtyardSafe(bx, by, 1.8, 1.8) && tryOccupy(bx, by, 1.25)) {
    gardenBenches.push([r2(bx), r2(by), r3(COURT_ANGLE + yawOff)])
  }
}

// H. VTN Architectural Planter Boxes along Courtyard Perimeter Bays
// Sample along court polygon segments that are >= 3.5m long, inset 0.55m into courtyard, clear of walkways!
for (let i = 0; i < corridors.court.length; i++) {
  const [ax, ay] = corridors.court[i], [bx, by] = corridors.court[(i + 1) % corridors.court.length]
  const segLen = Math.hypot(bx - ax, by - ay)
  if (segLen < 4.2) continue
  const ux = (bx - ax) / segLen, uy = (by - ay) / segLen
  const yaw = Math.atan2(uy, ux)
  // Determine inward normal pointing into courtyard
  let nx = -uy, ny = ux
  const midX = (ax + bx) / 2, midY = (ay + by) / 2
  if (!pointInPoly(midX + nx * 1.2, midY + ny * 1.2, corridors.court)) { nx = -nx; ny = -ny }
  const px = midX + nx * 0.58, py = midY + ny * 0.58
  if (!pointInPoly(px, py, corridors.court) || pointInPoly(px, py, corridors.pond)) continue
  if (onCourtyardPathOrStatue(px, py, 1.8)) continue
  const boxLen = Math.min(4.6, segLen - 1.4)
  if (tryOccupy(px, py, 1.4)) {
    planterBoxes.push([r2(px), r2(py), r3(yaw), r2(boxLen), 0.78])
  }
}

// I. Exterior Campus Perimeter: Surrounding Tropical Forest Trees, Royal Palms & Facade Planters!
// Valid exterior spot: NOT inside courtyard, NOT on buildingMask (buildingDist >= 2.6m), within stage bounds
function exteriorSafe(px, py, minBldgDist = 3.0) {
  if (px < -88 || px > 100 || py < -25 || py > 75) return false
  if (pointInPoly(px, py, corridors.court) || pointInPoly(px, py, corridors.pond)) return false
  const [cc, rr] = cellOf(px, py)
  if (cc >= 0 && cc < W && rr >= 0 && rr < H && buildingMask[rr * W + cc]) return false
  return buildingDist(px, py, minBldgDist + 0.5) >= minBldgDist
}

// South Main Entrance Avenue Royal Palms (flanking the South Entrance Plaza x in [-26, 14], y in [-23, -10])
for (const px of [-30, -23, -15, 4, 12, 20, 28, 38, 48, 58]) {
  const py = -14.5 + px * 0.11
  if (exteriorSafe(px, py, 3.2) && tryOccupy(px, py, 2.4)) {
    palms.push([r2(px), r2(py), r2(7.2 + rand() * 2.2)])
  }
}
// Pair of landmark palms inside the Courtyard flanking the Main South Arrival Walkway!
for (const uSide of [-4.8, 6.8]) {
  const [px, py] = courtWorld(uSide, -16.5)
  if (insideCourtyardSafe(px, py, 2.5, 2.5) && tryOccupy(px, py, 2.2)) {
    palms.push([r2(px), r2(py), r2(7.5 + rand() * 1.5)])
  }
}

// Exterior Tropical Shade & Flowering Trees ringing all 4 sides of the campus
const exteriorTreeRings = []
for (let x = -82; x <= 96; x += 8.5) {
  exteriorTreeRings.push([x, -21 + Math.max(0, x) * 0.08], [x, 66 + x * 0.04])
}
for (let y = -16; y <= 62; y += 8.0) {
  exteriorTreeRings.push([-80, y], [-86, y + 3.5], [92, y], [98, y + 3.5])
}
// Extra trees along South-East & South-West diagonal lawns
for (let x = 22; x <= 88; x += 8.5) exteriorTreeRings.push([x, -7.5 + x * 0.09])
for (let x = -78; x <= -34; x += 8.0) exteriorTreeRings.push([x, -9.5 - x * 0.15])

for (const [tx, ty] of exteriorTreeRings) {
  const jx = tx + (rand() - 0.5) * 1.8, jy = ty + (rand() - 0.5) * 1.8
  // Keep South Main Entrance driveway (-26..-14, y < -6) clear
  if (jx > -27 && jx < -12 && jy < -5) continue
  if (!exteriorSafe(jx, jy, 3.4)) continue
  if (!tryOccupy(jx, jy, 3.0, 'tree')) continue
  const sp = rand() < 0.22 ? 3 : Math.floor(rand() * 3)
  trees.push([r2(jx), r2(jy), sp, r2(7.0 + rand() * 3.2)])
}

// Exterior VTN Facade Planter Boxes hugging the outer building perimeter (1.0m..1.8m from outer walls)
for (let x = -70; x <= 84; x += 6.5) {
  for (const yProbe of [-14, -10, -6, -2, 2, 6, 56, 60, 64]) {
    if (x > -26 && x < -14 && yProbe < 0) continue // keep South Entrance open
    if (pointInPoly(x, yProbe, corridors.court) || pointInPoly(x, yProbe, corridors.pond)) continue
    const [cc, rr] = cellOf(x, yProbe)
    if (cc >= 0 && cc < W && rr >= 0 && rr < H && buildingMask[rr * W + cc]) continue
    const bd = buildingDist(x, yProbe, 2.5)
    if (bd >= 0.75 && bd <= 1.45 && tryOccupy(x, yProbe, 2.2)) {
      planterBoxes.push([r2(x), r2(yProbe), 0.1, 4.2, 0.85])
    }
  }
}

// Exterior benches along the South Entrance Arrival Plaza
for (const [bx, by, byaw] of [[-27.5, -13.5, 0.1], [-12.5, -12.2, 0.1], [-4.5, -11.5, 0.1]]) {
  if (exteriorSafe(bx, by, 2.0) && tryOccupy(bx, by, 1.3)) {
    gardenBenches.push([bx, by, byaw])
  }
}

/* ---------- 4. Lotus Pond Pads & Blossoms (strictly inside FPT_POND) ---------- */

const lotusPads = []     // [x, y, radius, yaw, greenIdx]
const lotusBlossoms = [] // [x, y, height, pinkIdx]
for (let tries = 0; tries < 1200 && lotusPads.length < 165; tries++) {
  const lx = 38.2 + rand() * 14.2
  const ly = 12.6 + rand() * 28.0
  if (!pointInPoly(lx, ly, corridors.pond)) continue
  if (polyEdgeDist(lx, ly, corridors.pond, true) < 0.65) continue
  if (lotusPads.some(([ox, oy]) => Math.hypot(ox - lx, oy - ly) < 0.62)) continue
  const rad = r2(0.38 + rand() * 0.44)
  lotusPads.push([r2(lx), r2(ly), rad, r2(rand() * 6.28), Math.floor(rand() * 3)])
  if (rand() < 0.30) {
    lotusBlossoms.push([r2(lx + (rand() - 0.5) * 0.22), r2(ly + (rand() - 0.5) * 0.22), r2(0.08 + rand() * 0.14), rand() < 0.72 ? 0 : 1])
  }
}

const layout = {
  meta: {
    courtAngle: COURT_ANGLE,
    plazaCenter: [PLAZA_CX, PLAZA_CY],
    statue: [r2(STATUE_POS[0]), r2(STATUE_POS[1])],
    pondDeck: [35.6, 26.5],
    drum: drumSpot,
    reception: receptionSpot,
  },
  trees,
  palms,
  cafeSets,
  picnicSets,
  gardenBenches,
  planterBoxes,
  lotusPads,
  lotusBlossoms,
  lobbyCoworkTables,
  indoorPots,
  rooms: {
    classDesks,
    labDesks,
    teacherDesks,
    commonsTables,
    commonsCounters,
    auditoriumSeats,
    auditoriumStage,
    meetingTables,
  },
}

writeFileSync(outUrl, JSON.stringify(layout))
const kb = (Buffer.byteLength(JSON.stringify(layout)) / 1024).toFixed(1)
console.log(`Wrote fpt-campus-layout.json (${kb} KB):`)
console.log(`  Trees: ${trees.length} 3D trees + ${palms.length} royal palms`)
console.log(`  Courtyard: ${cafeSets.length} umbrella café sets, ${picnicSets.length} picnic tables, ${gardenBenches.length} benches, ${planterBoxes.length} VTN planter boxes`)
console.log(`  Lotus pond: ${lotusPads.length} lotus pads, ${lotusBlossoms.length} lotus blossoms`)
console.log(`  Lobbies: drum at (${drumSpot}), reception at (${receptionSpot.slice(0,2)}), ${lobbyCoworkTables.length} cowork tables, ${indoorPots.length} potted plants`)
console.log(`  38 Rooms: ${classDesks.length} classroom desks, ${labDesks.length} computer lab desks, ${teacherDesks.length} teacher desks, ${commonsTables.length} canteen/commons tables, ${auditoriumSeats.length} auditorium seats, ${meetingTables.length} meeting tables`)
