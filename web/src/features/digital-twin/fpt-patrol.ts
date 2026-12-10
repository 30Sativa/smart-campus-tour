import { FPT_RING, type PlanPoint } from './fpt-plan'

/**
 * Three simulated robots going round the corridor loop of ĐH FPT HCM tầng 1, like the
 * NVH tầng 6 patrol but on one loop: each drives the same direction, stops to observe at
 * the patrol points and holds back when the robot ahead is closer than `FPT_SAFE_GAP`.
 * Pure functions with no I/O: the twin advances it in the browser; nothing is published.
 */
export const FPT_TICK = 0.05
/** Metres, centre to centre along the loop, below which a robot holds. */
export const FPT_SAFE_GAP = 3
export const FPT_OBSERVE_SECONDS = 12
/** Patrol points spaced round the loop where a robot stops to observe. */
export const FPT_STOP_COUNT = 8
/** Metres before a corner where the heading starts turning into the next leg. */
const TURN = 1.2

const legs = FPT_RING.map((from, index) => {
  const to = FPT_RING[(index + 1) % FPT_RING.length]
  return { from, to, length: Math.hypot(to.x - from.x, to.y - from.y), heading: Math.atan2(to.y - from.y, to.x - from.x) }
})
const starts = legs.map((_, index) => legs.slice(0, index).reduce((sum, leg) => sum + leg.length, 0))
export const FPT_RING_LENGTH = starts[starts.length - 1] + legs[legs.length - 1].length
export const FPT_STOPS = Array.from({ length: FPT_STOP_COUNT }, (_, index) => (index + 0.5) * FPT_RING_LENGTH / FPT_STOP_COUNT)

const wrap = (s: number) => ((s % FPT_RING_LENGTH) + FPT_RING_LENGTH) % FPT_RING_LENGTH
const ahead = (from: number, to: number) => wrap(to - from)
const turnBetween = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

/** The pose at arc length `s` on the loop; the heading eases into the next leg over the last `TURN` metres. */
export function ringPose(s: number): PlanPoint & { yaw: number } {
  const at = wrap(s)
  let index = starts.findIndex((start, i) => at < start + legs[i].length)
  if (index < 0) index = legs.length - 1
  const leg = legs[index], into = at - starts[index], t = leg.length ? into / leg.length : 0
  const next = legs[(index + 1) % legs.length]
  const left = leg.length - into
  const blend = left < TURN ? 0.5 * (1 - left / TURN) : 0
  const prev = legs[(index - 1 + legs.length) % legs.length]
  const back = into < TURN ? 0.5 * (1 - into / TURN) : 0
  const yaw = leg.heading + turnBetween(leg.heading, next.heading) * blend - turnBetween(prev.heading, leg.heading) * back
  return { x: leg.from.x + (leg.to.x - leg.from.x) * t, y: leg.from.y + (leg.to.y - leg.from.y) * t, yaw }
}

export type FptRobotMode = 'moving' | 'observing' | 'holding'
export type FptRobot = { id: string; number: number; color: string; s: number; speed: number; mode: FptRobotMode; remaining: number; nextStop: number; laps: number }
export type FptPatrolState = { seconds: number; robots: FptRobot[] }

const COLORS = ['#2563eb', '#d97706', '#0d9488']
/** One speed for all: with the same stops and dwell each robot repeats the one ahead, so they stay a third of the loop apart. */
const SPEED = 0.8

/** Three robots a third of the loop apart, each heading for the next patrol point ahead. */
export function createFptPatrol(): FptPatrolState {
  return {
    seconds: 0,
    robots: COLORS.map((color, index) => {
      const s = index * FPT_RING_LENGTH / COLORS.length
      const nextStop = FPT_STOPS.findIndex(stop => stop > s + 1e-6)
      return { id: `fpt-sim-${index + 1}`, number: index + 1, color, s, speed: SPEED, mode: 'moving', remaining: 0, nextStop: nextStop < 0 ? 0 : nextStop, laps: 0 }
    }),
  }
}

/** The free distance to the nearest robot ahead on the loop. */
function gapAhead(robots: FptRobot[], robot: FptRobot) {
  return Math.min(Infinity, ...robots.filter(other => other.id !== robot.id).map(other => ahead(robot.s, other.s)))
}

export function stepFptPatrol(state: FptPatrolState, dt = FPT_TICK): FptPatrolState {
  const robots = state.robots.map(robot => {
    if (robot.mode === 'observing') {
      const remaining = robot.remaining - dt
      return remaining > 0 ? { ...robot, remaining } : { ...robot, mode: 'moving' as const, remaining: 0, nextStop: (robot.nextStop + 1) % FPT_STOPS.length }
    }
    const room = gapAhead(state.robots, robot) - FPT_SAFE_GAP
    if (room <= 0) return { ...robot, mode: 'holding' as const }
    const toStop = ahead(robot.s, FPT_STOPS[robot.nextStop])
    const step = Math.min(robot.speed * dt, room)
    const arrived = step >= toStop
    const travelled = arrived ? toStop : step
    const raw = robot.s + travelled
    const s = wrap(raw)
    const laps = robot.laps + (raw >= FPT_RING_LENGTH ? 1 : 0)
    return arrived
      ? { ...robot, s, laps, mode: 'observing' as const, remaining: FPT_OBSERVE_SECONDS }
      : { ...robot, s, laps, mode: 'moving' as const }
  })
  return { seconds: state.seconds + dt, robots }
}

export const fptRobotPose = (robot: FptRobot) => ringPose(robot.s)

/** One line for the simulation list. */
export function fptRobotLabel(robot: FptRobot) {
  if (robot.mode === 'observing') return `Điểm ${robot.nextStop + 1} · quan sát ${Math.ceil(robot.remaining)}s`
  if (robot.mode === 'holding') return `Chờ robot phía trước → điểm ${robot.nextStop + 1}`
  return `Đang đi hành lang → điểm ${robot.nextStop + 1}`
}
