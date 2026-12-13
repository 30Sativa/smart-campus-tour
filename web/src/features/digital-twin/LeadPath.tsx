import { Line } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type ComponentRef } from 'react'
import { mapToScenePose, type Affine2D } from './map-config'
import { LEAD_DASH_SIZE, LEAD_GAP_SIZE, leadDashShift, leadLook } from './lead-look'
import type { ScenePoint } from './trail'

type MapPoint = { x: number; y: number }
type LineRef = ComponentRef<typeof Line>

/**
 * The way the robot is driving now, to the stop it will stop at (ADR-0091 update): map-frame points, the robot first
 * and the stop last. Drawn only while the robot drives a leg; the caller drops it once the robot is at the stop.
 */
export type TwinLead = {
  points: MapPoint[]
  /** Where the robot is drawn at `now` (ms, `performance.now()`): the line starts there each frame, on the gliding robot. */
  start?: (now: number) => MapPoint | null
  transform?: Affine2D
  groundY?: number
  /** The scene's size against the default (a model drawn smaller shortens the dashes with it). */
  scale?: number
  /** Brighter, wider and glowing: the viewer follows the robot. */
  emphasis: boolean
  /** The robot's position is old: the line is faded, like the robot. */
  faded?: boolean
}

/** Moves of the start smaller than this (scene metres) do not rebuild the line. */
const START_STEP = 0.02
const LIFT = 0.05

const toScene = (point: MapPoint, transform: Affine2D | undefined, y: number): ScenePoint => {
  const { position } = mapToScenePose({ x: point.x, y: point.y, yaw: 0 }, transform)
  return [position[0], y, position[2]]
}

/** The viewer asked for less motion: the dashes stand still, like the flowing line on the 2D maps. */
const stillDashes = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

/**
 * A dashed white line over the floor from the robot to its next stop, drawn through walls (the robot's own locator
 * ring is too) so the stop it heads for is never hidden. Its dashes run towards the stop, the way the Nav2 path flows
 * on the 2D maps. Following the robot adds a soft blue glow under it.
 */
export function LeadPath({ lead }: { lead: TwinLead }) {
  const { transform, groundY = 0, scale = 1, start } = lead
  const y = groundY + LIFT
  const points = useMemo(() => lead.points.map(point => toScene(point, transform, y)), [lead.points, transform, y])
  const core = useRef<LineRef>(null)
  const halo = useRef<LineRef>(null)
  const drawnStart = useRef<ScenePoint | null>(null)
  const still = useMemo(() => stillDashes(), [])
  useFrame((state, delta) => {
    // The scene draws on demand, so the flow asks for the next frame itself; it only runs while a leg is being driven.
    if (!still && core.current) {
      core.current.material.dashOffset += leadDashShift(delta, scale)
      state.invalidate()
    }
    const live = start?.(performance.now())
    if (!live || points.length < 2) return
    const first = toScene(live, transform, y)
    const last = drawnStart.current ?? points[0]
    if (Math.hypot(first[0] - last[0], first[2] - last[2]) < START_STEP) return
    drawnStart.current = first
    const flat = [first, ...points.slice(1)].flat()
    for (const line of [core.current, halo.current]) {
      if (!line) continue
      line.geometry.setPositions(flat)
      line.computeLineDistances()
    }
  })
  // A new set of points (a new poll or a new plan), or a glow just switched on, is drawn as given; the next frame moves
  // its start onto the robot.
  useEffect(() => { drawnStart.current = null }, [points, lead.emphasis, lead.faded])
  if (points.length < 2) return null
  const look = leadLook(lead)
  return <group name="tour-lead">
    {look.halo && <Line ref={halo} name="tour-lead-glow" points={points} color={look.halo.color} lineWidth={look.halo.width}
      transparent opacity={look.halo.opacity} depthTest={false} depthWrite={false} toneMapped={false} renderOrder={8} />}
    <Line ref={core} name="tour-lead-line" points={points} color={look.color} lineWidth={look.width} dashed dashSize={LEAD_DASH_SIZE * scale} gapSize={LEAD_GAP_SIZE * scale}
      transparent opacity={look.opacity} depthTest={false} depthWrite={false} toneMapped={false} renderOrder={9} />
  </group>
}
