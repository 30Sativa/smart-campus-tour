/**
 * ADR-0088: where the Tour robot is, for the Viewer's 2D map and 3D Twin. Polled every 1.5 s while the Tour runs and
 * the tab is visible (React Query stops interval refetches in a hidden tab); drawing interpolates between samples.
 */
import { useCallback, useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { MapPose } from '../../digital-twin/map-config'
import { getStudentRobotPosition, studentRobotPositionKey, type ViewerRobotPosition } from '../invitation/student-tour-view'

export const ROBOT_POSITION_POLL_MS = 1500

/** The yaw `t` of the way from `from` to `to`, turning the short way round (never a full spin across ±π). */
export function lerpYaw(from: number, to: number, t: number) {
  const turn = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  return Math.atan2(Math.sin(from + turn * t), Math.cos(from + turn * t))
}

export function lerpPose(from: MapPose, to: MapPose, t: number): MapPose {
  const k = Math.min(1, Math.max(0, t))
  return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, yaw: lerpYaw(from.yaw, to.yaw, k) }
}

type Sample = { pose: MapPose; receivedAt: number }
type Samples = { from: Sample | null; to: Sample | null }

/**
 * The pose to draw at `now`: one poll interval behind the newest sample, moving from the previous sample to it over
 * that interval, so the robot glides instead of jumping every 1.5 s. A single sample is drawn where it is.
 */
export function sampleBetween(samples: Samples, now: number, intervalMs = ROBOT_POSITION_POLL_MS): MapPose | null {
  const { from, to } = samples
  if (!to) return null
  if (!from) return to.pose
  return lerpPose(from.pose, to.pose, (now - to.receivedAt) / intervalMs)
}

export type ViewerRobotPositionState = {
  /** The newest answer; `stale` also turns on while the last poll failed. Null: no robot to show. */
  position: ViewerRobotPosition | null
  /** The interpolated pose at `now` (`performance.now()` ms), null without a position. Stable across renders. */
  samplePose: (now: number) => MapPose | null
}

export function useViewerRobotPosition(tourId: string, running: boolean): ViewerRobotPositionState {
  const query = useQuery({
    queryKey: studentRobotPositionKey(tourId),
    queryFn: ({ signal }) => getStudentRobotPosition(tourId, signal),
    enabled: running,
    retry: false,
    refetchInterval: running ? ROBOT_POSITION_POLL_MS : false,
  })
  const data = running ? query.data ?? null : null
  const samples = useRef<Samples>({ from: null, to: null })
  // A new answer becomes the target; the pose being drawn now becomes the start, so the glide never jumps back.
  useEffect(() => {
    if (!data) {
      samples.current = { from: null, to: null }
      return
    }
    const now = performance.now()
    const drawn = sampleBetween(samples.current, now)
    samples.current = { from: drawn ? { pose: drawn, receivedAt: now } : null, to: { pose: data.pose, receivedAt: now } }
  }, [data])
  const samplePose = useCallback((now: number) => sampleBetween(samples.current, now), [])
  const position = data && query.isError ? { ...data, stale: true } : data
  return { position, samplePose }
}
