import { useState } from 'react'

export type ScenePoint = [number, number, number]
export type TrailSample = { point: ScenePoint; at: number }
/** A robot's recent path on the 3D scene, drawn as a line under it. */
export type TwinTrail = { id: string; color: string; points: ScenePoint[] }

/** A new point only after the robot has moved this far (scene units), so jitter at rest draws nothing. */
export const TRAIL_MIN_STEP = 0.08
/** How far back a trail reaches. */
export const TRAIL_MAX_AGE_MS = 10 * 60_000
export const TRAIL_MAX_POINTS = 400
/** A jump longer than this (relocalisation, another map) starts a new trail instead of drawing a line through walls. */
export const TRAIL_MAX_JUMP = 4

const distance = (a: ScenePoint, b: ScenePoint) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/**
 * The trail with `point` reported at `at`: unchanged when the robot has not moved far enough, restarted after a jump,
 * and trimmed to the last `TRAIL_MAX_AGE_MS` and `TRAIL_MAX_POINTS`. Returns the same array when nothing changes.
 */
export function extendTrail(trail: TrailSample[], point: ScenePoint, at: number): TrailSample[] {
  const last = trail.at(-1)
  if (last && distance(last.point, point) > TRAIL_MAX_JUMP) return [{ point, at }]
  const kept = trail.filter(sample => at - sample.at <= TRAIL_MAX_AGE_MS)
  if (last && kept.length === trail.length && distance(last.point, point) < TRAIL_MIN_STEP) return trail
  const next = last && distance(last.point, point) < TRAIL_MIN_STEP ? kept : [...kept, { point, at }]
  return next.length > TRAIL_MAX_POINTS ? next.slice(next.length - TRAIL_MAX_POINTS) : next
}

/**
 * Collects each robot's reported scene points into a trail while the view is open. Robots without a point keep their
 * trail but add nothing; a robot no longer listed loses it. Only what the robots reported is drawn, never a planned path.
 * The result keeps its identity until a point or a colour changes, so the memoised scene does not redraw for nothing.
 */
export function useRobotTrails(robots: { id: string; color: string; point: ScenePoint | null }[], now: number): TwinTrail[] {
  const key = robots.map(robot => `${robot.id}:${robot.color}:${robot.point?.map(value => value.toFixed(3)).join(',') ?? '-'}`).join('|')
  const [held, setHeld] = useState<{ key: string; samples: Map<string, TrailSample[]>; trails: TwinTrail[] }>({ key: '', samples: new Map(), trails: [] })
  if (held.key === key) return held.trails
  // A changed report: derive the next trails during render (no effect copying state into state).
  const samples = new Map<string, TrailSample[]>()
  for (const robot of robots) {
    const before = held.samples.get(robot.id) ?? []
    samples.set(robot.id, robot.point ? extendTrail(before, robot.point, now) : before)
  }
  const trails = robots.flatMap(robot => {
    const points = samples.get(robot.id)!
    return points.length > 1 ? [{ id: robot.id, color: robot.color, points: points.map(sample => sample.point) }] : []
  })
  setHeld({ key, samples, trails })
  return trails
}
