import { describe, expect, it } from 'vitest'
import { createFptPatrol, fptRobotLabel, ringPose, stepFptPatrol, FPT_RING_LENGTH, FPT_SAFE_GAP, FPT_STOPS } from './fpt-patrol'
import { fptInterpolatedPose, fptTwinRobots } from './use-fpt-patrol'
import { FPT_COURT, FPT_LEDS, FPT_RING, type PlanPoint } from './fpt-plan'

const inside = (point: PlanPoint, polygon: PlanPoint[]) => {
  let hit = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j]
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) hit = !hit
  }
  return hit
}
const wrap = (s: number) => ((s % FPT_RING_LENGTH) + FPT_RING_LENGTH) % FPT_RING_LENGTH

describe('ĐH FPT HCM tầng 1 corridor data', () => {
  it('has one corridor loop round the courtyard and LED bars every 4 m along every corridor', () => {
    expect(FPT_RING_LENGTH).toBeGreaterThan(300)
    expect(FPT_RING_LENGTH).toBeLessThan(360)
    // The loop goes round the courtyard: its centre is inside the loop, not on it.
    const centre = FPT_COURT.reduce((sum, point) => ({ x: sum.x + point.x / FPT_COURT.length, y: sum.y + point.y / FPT_COURT.length }), { x: 0, y: 0 })
    expect(inside(centre, FPT_RING)).toBe(true)
    expect(FPT_LEDS.length).toBeGreaterThan(80)
    for (const led of FPT_LEDS) {
      // All bars alike, over the corridors only, never over the open courtyard.
      expect(led.length).toBe(1.2)
      expect(inside(led, FPT_COURT)).toBe(false)
      // Evenly spaced: the nearest other bar is about one step away.
      const nearest = Math.min(...FPT_LEDS.filter(other => other !== led).map(other => Math.hypot(other.x - led.x, other.y - led.y)))
      expect(nearest).toBeGreaterThan(2.5)
      expect(nearest).toBeLessThan(5)
    }
  })
})

describe('FPT corridor patrol', () => {
  it('sends three robots round the loop, stopping at the patrol points and never closer than the safe gap', () => {
    let state = createFptPatrol()
    expect(state.robots).toHaveLength(3)
    const start = state.robots.map(robot => robot.s)
    let closest = Infinity, observed = 0
    for (let i = 0; i < 20000; i++) {
      state = stepFptPatrol(state)
      for (const robot of state.robots) {
        if (robot.mode === 'observing') observed++
        for (const other of state.robots) if (other !== robot) closest = Math.min(closest, wrap(other.s - robot.s))
      }
    }
    expect(closest).toBeGreaterThanOrEqual(FPT_SAFE_GAP - 1e-6)
    expect(observed).toBeGreaterThan(0)
    // 1000 s at 0.8 m/s with 12 s stops: more than one lap each, still spread round the loop.
    for (const [index, robot] of state.robots.entries()) {
      expect(robot.laps).toBeGreaterThanOrEqual(1)
      expect(robot.s).not.toBeCloseTo(start[index], 0)
    }
    expect(FPT_STOPS).toHaveLength(8)
    expect(fptRobotLabel(state.robots[0])).toMatch(/điểm \d/)
  })

  it('places a robot on the loop with a heading that turns smoothly at the corners', () => {
    let previous = ringPose(0).yaw, largest = 0
    for (let s = 0.1; s < FPT_RING_LENGTH; s += 0.1) {
      const pose = ringPose(s)
      largest = Math.max(largest, Math.abs(Math.atan2(Math.sin(pose.yaw - previous), Math.cos(pose.yaw - previous))))
      previous = pose.yaw
    }
    expect(largest).toBeLessThan(0.35)
    expect(ringPose(FPT_RING_LENGTH + 5)).toEqual(ringPose(5))
  })

  it('hands the scene three dimmed robots on the FPT plan, each with its own per-frame pose', () => {
    const state = createFptPatrol()
    const robots = fptTwinRobots(state, { playing: true, livePose: index => ({ x: index, y: 0, yaw: 0 }) })
    expect(robots.map(robot => robot.name)).toEqual(['S1', 'S2', 'S3'])
    expect(robots.every(robot => robot.synthetic)).toBe(true)
    expect(robots.map(robot => robot.livePose?.().x)).toEqual([0, 1, 2])
    const next = stepFptPatrol(state)
    const half = fptInterpolatedPose({ previous: state, current: next, steppedAt: 1000, tickMs: 50 }, 0, 1025)
    expect(half.x).toBeCloseTo((ringPose(state.robots[0].s).x + ringPose(next.robots[0].s).x) / 2)
  })
})
