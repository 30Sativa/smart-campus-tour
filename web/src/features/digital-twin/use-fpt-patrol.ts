import { useCallback, useEffect, useRef, useState } from 'react'
import { createFptPatrol, fptRobotPose, stepFptPatrol, FPT_TICK, type FptPatrolState } from './fpt-patrol'
import { FPT_PLAN_TRANSFORM, FPT_SCALE } from './fpt-plan'
import type { RobotPose } from './demo-motion'
import type { TwinRobot } from './twin-scene-types'

/** React (the simulation list) sees the patrol at most this often; the 3D robots read it every frame. */
const SNAPSHOT_MS = 250

type Clock = { previous: FptPatrolState; current: FptPatrolState; steppedAt: number; tickMs: number }
const shortest = (from: number, to: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from))

/** Robot `index`'s pose at `now`, between the last two ticks. */
export function fptInterpolatedPose(clock: Clock, index: number, now: number): RobotPose {
  const to = fptRobotPose(clock.current.robots[index])
  const fromRobot = clock.previous.robots[index]
  if (!fromRobot) return to
  const from = fptRobotPose(fromRobot)
  // A wrap round the loop's start is a short step, not a jump across the floor.
  if (Math.hypot(to.x - from.x, to.y - from.y) > 2) return to
  const t = Math.min(1, Math.max(0, (now - clock.steppedAt) / clock.tickMs))
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, yaw: from.yaw + (shortest(from.yaw, to.yaw) - from.yaw) * t }
}

/**
 * The three-robot corridor patrol of ĐH FPT HCM tầng 1, computed in the browser while
 * `running` (and playing), the same way as the NVH patrol (`useSimulatedPatrol`).
 */
export function useFptPatrol(running = true) {
  const [state, setSnapshot] = useState(createFptPatrol)
  const clock = useRef<Clock>({ previous: state, current: state, steppedAt: 0, tickMs: FPT_TICK * 1000 })
  const [playing, setPlaying] = useState(true)
  const advancing = running && playing
  useEffect(() => {
    if (!advancing) return
    let previous = performance.now(), accumulator = 0, published = 0
    const timer = window.setInterval(() => {
      const now = performance.now()
      const elapsed = Math.min((now - previous) / 1000, 0.25)
      previous = now
      if (document.hidden) { accumulator = 0; return }
      accumulator += elapsed
      const ticks = Math.floor((accumulator + 1e-9) / FPT_TICK)
      accumulator -= ticks * FPT_TICK
      if (!ticks) return
      let next = clock.current.current, before = next
      for (let i = 0; i < ticks; i++) { before = next; next = stepFptPatrol(next) }
      clock.current = { previous: before, current: next, steppedAt: now, tickMs: FPT_TICK * 1000 }
      if (now - published >= SNAPSHOT_MS) { published = now; setSnapshot(next) }
    }, 50)
    return () => { window.clearInterval(timer); setSnapshot(clock.current.current) }
  }, [advancing])
  const reset = useCallback(() => {
    const next = createFptPatrol()
    clock.current = { previous: next, current: next, steppedAt: performance.now(), tickMs: FPT_TICK * 1000 }
    setSnapshot(next)
  }, [])
  const livePose = useCallback((index: number) => fptInterpolatedPose(clock.current, index, performance.now()), [])
  return { state, playing, setPlaying, reset, livePose }
}

/** The patrol robots as scene robots beside real ones: dimmed, labelled "Mô phỏng", moved every frame. */
export function fptTwinRobots(state: FptPatrolState, { playing, livePose }: { playing: boolean; livePose?: (index: number) => RobotPose }): TwinRobot[] {
  return state.robots.map((robot, index) => ({
    id: robot.id, name: `S${robot.number}`, color: robot.color, pose: fptRobotPose(robot),
    livePose: livePose ? () => livePose(index) : undefined,
    transform: FPT_PLAN_TRANSFORM, scale: FPT_SCALE, groundY: 0, exactPose: true, synthetic: true,
    active: robot.mode === 'moving' && playing, focused: false, stale: false, headYaw: 0,
    traffic: robot.mode === 'holding' ? 'hold' as const : 'clear' as const,
  }))
}
