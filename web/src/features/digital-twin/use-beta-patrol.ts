import { useCallback, useEffect, useRef, useState } from 'react'
import { BETA_TICK, betaRobotPose, createBetaPatrol, stepBetaPatrol } from './beta-patrol'
import { BETA_PLAN_TRANSFORM, BETA_SCALE } from './beta-plan'
import type { FptPatrolState } from './fpt-patrol'
import type { RobotPose } from './demo-motion'
import type { TwinRobot } from './twin-scene-types'

const SNAPSHOT_MS = 250
type Clock = { previous: FptPatrolState; current: FptPatrolState; steppedAt: number; tickMs: number }
const shortest = (from: number, to: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from))

export function betaInterpolatedPose(clock: Clock, index: number, now: number): RobotPose {
  const to = betaRobotPose(clock.current.robots[index])
  const fromRobot = clock.previous.robots[index]
  if (!fromRobot) return to
  const from = betaRobotPose(fromRobot)
  if (Math.hypot(to.x - from.x, to.y - from.y) > 1.5) return to
  const t = Math.min(1, Math.max(0, (now - clock.steppedAt) / clock.tickMs))
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, yaw: from.yaw + (shortest(from.yaw, to.yaw) - from.yaw) * t }
}

export function useBetaPatrol(running = true) {
  const [state, setSnapshot] = useState(createBetaPatrol)
  const clock = useRef<Clock>({ previous: state, current: state, steppedAt: 0, tickMs: BETA_TICK * 1000 })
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
      const ticks = Math.floor((accumulator + 1e-9) / BETA_TICK)
      accumulator -= ticks * BETA_TICK
      if (!ticks) return
      let next = clock.current.current, before = next
      for (let i = 0; i < ticks; i++) { before = next; next = stepBetaPatrol(next) }
      clock.current = { previous: before, current: next, steppedAt: now, tickMs: BETA_TICK * 1000 }
      if (now - published >= SNAPSHOT_MS) { published = now; setSnapshot(next) }
    }, 50)
    return () => { window.clearInterval(timer); setSnapshot(clock.current.current) }
  }, [advancing])
  const reset = useCallback(() => {
    const next = createBetaPatrol()
    clock.current = { previous: next, current: next, steppedAt: performance.now(), tickMs: BETA_TICK * 1000 }
    setSnapshot(next)
  }, [])
  const livePose = useCallback((index: number) => betaInterpolatedPose(clock.current, index, performance.now()), [])
  return { state, playing, setPlaying, reset, livePose }
}

export function betaTwinRobots(state: FptPatrolState, { playing, livePose }: { playing: boolean; livePose?: (index: number) => RobotPose }): TwinRobot[] {
  return state.robots.map((robot, index) => ({
    id: robot.id, name: `S${robot.number}`, color: robot.color, pose: betaRobotPose(robot),
    livePose: livePose ? () => livePose(index) : undefined,
    transform: BETA_PLAN_TRANSFORM, scale: BETA_SCALE, groundY: 0, exactPose: true, synthetic: true,
    active: robot.mode === 'moving' && playing, focused: false, stale: false, headYaw: 0,
    traffic: robot.mode === 'holding' ? 'hold' as const : 'clear' as const,
  }))
}
