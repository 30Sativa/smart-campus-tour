import { BETA_RING } from './beta-plan'
import type { PlanPoint } from './fpt-plan'
import type { FptPatrolState, FptRobot } from './fpt-patrol'

/**
 * Two simulated robots patrolling the scanned lobby & East Hall of Tòa Beta (`betea-v2`),
 * staying >= 0.55 m clear of every LiDAR wall and structural column.
 * Pure browser-only simulation; never counted as physical robots and locked off while a Tour runs.
 */
export const BETA_TICK = 0.05
export const BETA_SAFE_GAP = 2.4
export const BETA_OBSERVE_SECONDS = 8
export const BETA_STOP_COUNT = 4
const TURN = 0.7

const legs = BETA_RING.map((from, index) => {
  const to = BETA_RING[(index + 1) % BETA_RING.length]
  return { from, to, length: Math.hypot(to.x - from.x, to.y - from.y), heading: Math.atan2(to.y - from.y, to.x - from.x) }
})
const starts = legs.map((_, index) => legs.slice(0, index).reduce((sum, leg) => sum + leg.length, 0))
export const BETA_RING_LENGTH = starts[starts.length - 1] + legs[legs.length - 1].length
export const BETA_STOPS = Array.from({ length: BETA_STOP_COUNT }, (_, index) => (index + 0.5) * BETA_RING_LENGTH / BETA_STOP_COUNT)

const wrap = (s: number) => ((s % BETA_RING_LENGTH) + BETA_RING_LENGTH) % BETA_RING_LENGTH
const ahead = (from: number, to: number) => wrap(to - from)
const turnBetween = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

export function betaRingPose(s: number): PlanPoint & { yaw: number } {
  const at = wrap(s)
  let index = starts.findIndex((start, i) => at < start + legs[i].length)
  if (index < 0) index = legs.length - 1
  const leg = legs[index]
  const into = at - starts[index]
  const t = leg.length ? into / leg.length : 0
  const next = legs[(index + 1) % legs.length]
  const left = leg.length - into
  const blend = left < TURN ? 0.5 * (1 - left / TURN) : 0
  const prev = legs[(index - 1 + legs.length) % legs.length]
  const back = into < TURN ? 0.5 * (1 - into / TURN) : 0
  const yaw = leg.heading + turnBetween(leg.heading, next.heading) * blend - turnBetween(prev.heading, leg.heading) * back
  return { x: leg.from.x + (leg.to.x - leg.from.x) * t, y: leg.from.y + (leg.to.y - leg.from.y) * t, yaw }
}

const COLORS = ['#2563eb', '#d97706']
const SPEED = 0.55

export function createBetaPatrol(): FptPatrolState {
  return {
    seconds: 0,
    robots: COLORS.map((color, index) => {
      const s = index * BETA_RING_LENGTH / COLORS.length
      const nextStop = BETA_STOPS.findIndex(stop => stop > s + 1e-6)
      return { id: `beta-sim-${index + 1}`, number: index + 1, color, s, speed: SPEED, mode: 'moving', remaining: 0, nextStop: nextStop < 0 ? 0 : nextStop, laps: 0 }
    }),
  }
}

function gapAhead(robots: FptRobot[], robot: FptRobot) {
  return Math.min(Infinity, ...robots.filter(other => other.id !== robot.id).map(other => ahead(robot.s, other.s)))
}

export function stepBetaPatrol(state: FptPatrolState, dt = BETA_TICK): FptPatrolState {
  const robots = state.robots.map(robot => {
    if (robot.mode === 'observing') {
      const remaining = robot.remaining - dt
      return remaining > 0 ? { ...robot, remaining } : { ...robot, mode: 'moving' as const, remaining: 0, nextStop: (robot.nextStop + 1) % BETA_STOPS.length }
    }
    const room = gapAhead(state.robots, robot) - BETA_SAFE_GAP
    if (room <= 0) return { ...robot, mode: 'holding' as const }
    const toStop = ahead(robot.s, BETA_STOPS[robot.nextStop])
    const step = Math.min(robot.speed * dt, room)
    const arrived = step >= toStop
    const travelled = arrived ? toStop : step
    const raw = robot.s + travelled
    const s = wrap(raw)
    const laps = robot.laps + (raw >= BETA_RING_LENGTH ? 1 : 0)
    return arrived
      ? { ...robot, s, laps, mode: 'observing' as const, remaining: BETA_OBSERVE_SECONDS }
      : { ...robot, s, laps, mode: 'moving' as const }
  })
  return { seconds: state.seconds + dt, robots }
}

export const betaRobotPose = (robot: FptRobot) => betaRingPose(robot.s)

const STOP_NAMES = ['Dãy bàn vách kính', 'Lối vào quán', 'Trước quầy thu ngân', 'Khu chờ nhận nước']
export function betaRobotLabel(robot: FptRobot) {
  const place = STOP_NAMES[robot.nextStop] ?? `Điểm ${robot.nextStop + 1}`
  if (robot.mode === 'observing') return `${place} · quan sát ${Math.ceil(robot.remaining)}s`
  if (robot.mode === 'holding') return `Chờ robot phía trước → ${place}`
  return `Đang đi trong quán → ${place}`
}
