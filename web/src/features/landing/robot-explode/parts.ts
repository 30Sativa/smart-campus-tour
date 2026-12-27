/** How each part of the catalogue (`digital-twin/robot-parts.ts`) moves when the Home page takes the robot apart. */
import { type PartGroupId, type Vec3, type ExplodeRule, partGroup } from '../../digital-twin/robot-parts'

/** Half the robot body footprint (x: side, z: front), used to tell which side a part sits on. */
const HALF_X = 0.28
const HALF_Z = 0.4

/**
 * Where a part goes when the robot comes apart, as an offset from its
 * assembled position. `center` is the part's (or rigid group's) centre.
 */
export function explodeOffset(rule: ExplodeRule, center: Vec3): Vec3 {
  const [x, y, z] = center
  switch (rule.kind) {
    case 'fixed':
      return [0, 0, 0]
    case 'up': {
      const spread = rule.spread ?? 0
      return [x * spread, rule.distance, z * spread]
    }
    case 'out': {
      const ax = x / HALF_X
      const az = z / HALF_Z
      const big = Math.max(Math.abs(ax), Math.abs(az))
      const lift = rule.lift ?? 0
      if (big < 1e-6) return [0, lift, rule.distance]
      // Near a corner both sides count; otherwise leave through the nearer side.
      if (Math.min(Math.abs(ax), Math.abs(az)) / big > 0.75) {
        const length = Math.hypot(x, z)
        return [(x / length) * rule.distance, lift, (z / length) * rule.distance]
      }
      return Math.abs(ax) >= Math.abs(az)
        ? [Math.sign(x) * rule.distance, lift, 0]
        : [0, lift, Math.sign(z) * rule.distance]
    }
    case 'stack':
      return [0, rule.distance + Math.max(0, y - rule.from) * (rule.gain - 1), 0]
  }
}

/**
 * The order the robot is put together in, from the frame up and the casing
 * last. Taking it apart runs the same order backwards.
 */
export const ASSEMBLY_ORDER: readonly PartGroupId[] = [
  'frame', 'caster', 'motor', 'wheel', 'battery', 'driver', 'drv', 'pcb', 'pc',
  'lid', 'lidar', 'column', 'pantilt', 'head', 'quest',
  'sonar', 'camera', 'screen', 'lowershell', 'shell', 'screw',
]

/**
 * Puts the moves in assembly order: groups as in `ASSEMBLY_ORDER`; within a
 * group, parts pulled out sideways go on round the body starting at the front
 * (+Z) and turning towards +X, and lifted parts go on from the bottom up.
 */
export function orderMoves<T extends { group: PartGroupId; centre: Vec3 }>(moves: readonly T[]): T[] {
  const around = ([x, , z]: Vec3) => (Math.atan2(x, z) + 2 * Math.PI) % (2 * Math.PI)
  return [...moves].sort((a, b) => {
    const byGroup = ASSEMBLY_ORDER.indexOf(a.group) - ASSEMBLY_ORDER.indexOf(b.group)
    if (byGroup !== 0) return byGroup
    return partGroup(a.group).explode.kind === 'out' ? around(a.centre) - around(b.centre) : a.centre[1] - b.centre[1]
  })
}

/** How far apart, in metres, a piece and its mirror image may sit (and differ in size) and still count as a pair. */
const MIRROR_TOLERANCE = { place: 0.035, size: 0.02 }

/**
 * Bundles pieces that move together into one move: the whole group when it
 * goes `together` (the screws), and otherwise a piece with its mirror image on
 * the other side of the robot (the two wheels, the left and right panels).
 * Anything without a twin, such as a front panel, moves on its own.
 */
export function pairMoves<T extends { group: PartGroupId; centre: Vec3; size: Vec3 }>(units: readonly T[]): T[][] {
  const moves: T[][] = []
  const byGroup = new Map<PartGroupId, T[]>()
  for (const unit of units) byGroup.set(unit.group, [...(byGroup.get(unit.group) ?? []), unit])
  for (const [group, members] of byGroup) {
    if (partGroup(group).together) {
      moves.push(members)
      continue
    }
    const free = new Set(members)
    for (const unit of members) {
      if (!free.has(unit)) continue
      free.delete(unit)
      const [x, y, z] = unit.centre
      const twin = Math.abs(x) < MIRROR_TOLERANCE.place ? undefined : [...free].find(other =>
        Math.abs(other.centre[0] + x) < MIRROR_TOLERANCE.place
        && Math.abs(other.centre[1] - y) < MIRROR_TOLERANCE.place
        && Math.abs(other.centre[2] - z) < MIRROR_TOLERANCE.place
        && other.size.every((value, axis) => Math.abs(value - unit.size[axis]) < MIRROR_TOLERANCE.size))
      if (twin) free.delete(twin)
      moves.push(twin ? [unit, twin] : [unit])
    }
  }
  return moves
}

/** How long one move takes, relative to a normal part; small repeated pieces go quicker, all the screws together a little slower. */
const PIECE_TURN: Partial<Record<PartGroupId, number>> = { screw: 1.4, pantilt: 0.6, sonar: 0.7, caster: 0.8, lowershell: 0.7, shell: 0.7, camera: 0.7 }
/** Share of each turn the piece spends still, so one move visibly ends before the next begins. */
const PAUSE = 0.12

/** One move of the assembly: a piece, a mirrored pair or a rigid block going onto the frame. */
export type Step = {
  group: PartGroupId
  /** 1-based position among the moves of its group, and how many that group has. */
  number: number
  of: number
  /** When the move starts and how long it takes, as fractions of the whole assembly. */
  start: number
  length: number
}

/**
 * Lays the moves end to end: every group in `ASSEMBLY_ORDER`, and within a
 * group its `moves[group]` moves one after another. Only one move is ever
 * under way. The frame has no move; everything is put on it.
 */
export function planAssembly(moves: Partial<Record<PartGroupId, number>>): { steps: Map<PartGroupId, Step[]>; turns: number } {
  const queue: { group: PartGroupId; number: number; of: number; turn: number }[] = []
  for (const group of ASSEMBLY_ORDER) {
    if (group === 'frame') continue
    const of = moves[group] ?? 0
    for (let number = 1; number <= of; number += 1) queue.push({ group, number, of, turn: PIECE_TURN[group] ?? 1 })
  }
  const turns = queue.reduce((sum, move) => sum + move.turn, 0)
  const steps = new Map<PartGroupId, Step[]>()
  let at = 0
  for (const move of queue) {
    const step = { group: move.group, number: move.number, of: move.of, start: at / turns, length: (move.turn * (1 - PAUSE)) / turns }
    steps.set(move.group, [...(steps.get(move.group) ?? []), step])
    at += move.turn
  }
  return { steps, turns }
}

function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
}

/** How far a piece is from its place (0 on the frame, 1 fully apart) when the robot is at `progress` (0 together, 1 apart). */
export function stepApart(progress: number, step: Step | undefined): number {
  if (!step) return 0
  const placed = (1 - progress - step.start) / step.length
  return 1 - easeInOut(Math.min(1, Math.max(0, placed)))
}

/** The move whose turn (its motion and the short pause after it) covers `progress`; null while the robot is still. */
export function stepAt(progress: number, steps: ReadonlyMap<PartGroupId, Step[]>): Step | null {
  if (progress <= 0 || progress >= 1) return null
  const placed = 1 - progress
  for (const list of steps.values()) {
    for (const step of list) if (placed >= step.start && placed < step.start + step.length / (1 - PAUSE)) return step
  }
  return null
}

/** The casing: it opens out of the way, and turns see-through, to show a part inside the robot. */
export const CASING: ReadonlySet<PartGroupId> = new Set(['shell', 'lowershell', 'lid', 'screw'])
/** Lifted together with the lid when the robot is opened: the top plate and everything standing on it. */
const TOP_SECTION: ReadonlySet<PartGroupId> = new Set(['lid', 'lidar', 'column', 'pantilt', 'head', 'quest'])
/** How far the top section rises, in metres, and how much of their way out the side panels and screws go. */
export const OPEN = { lift: 0.32, sides: 0.55 } as const

/**
 * Where a part goes when the robot is opened (not taken apart): the top
 * section rises off the frame and the side panels and screws slide part of
 * their way out, so the boards, battery and motors inside can be seen. Parts
 * inside stay where they are. `apart` is the part's offset when taken apart.
 */
export function openOffset(group: PartGroupId, apart: Vec3): Vec3 {
  if (TOP_SECTION.has(group)) return [0, OPEN.lift, 0]
  if (group === 'shell' || group === 'lowershell' || group === 'screw') return [apart[0] * OPEN.sides, apart[1] * OPEN.sides, apart[2] * OPEN.sides]
  return [0, 0, 0]
}
