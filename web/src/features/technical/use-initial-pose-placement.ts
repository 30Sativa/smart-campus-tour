import { useEffect, useState } from 'react'
import type { InitialPoseDraft } from './initial-pose'
import { POSE_WAIT_REFRESH_MS, SETUP_REFRESH_MS } from './robot-setup-helpers'
import type { PhysicalRobotOption } from '../robots/api/robots'
import type { InitialPoseSource } from './api/robot-admin'
import { useRobotDiagnostics } from './dashboard-hooks'
import { useRefreshPhysicalRobots, useSetRobotInitialPose } from './robot-hooks'

/**
 * Initial pose placement from the web (ADR-0100), shared by the deployment check and the robot page map section so
 * both send, wait and show the same way: pick on the map (or "Dùng lại" the saved pose), send once, then wait until
 * the robot reports a pose newer than the one it had when the request went out. Nothing is ever sent on its own.
 */
export function useInitialPosePlacement(robot: PhysicalRobotOption) {
  const mutation = useSetRobotInitialPose()
  const refreshRobots = useRefreshPhysicalRobots()
  const [baselineAt, setBaselineAt] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [draft, setDraft] = useState<InitialPoseDraft | null>(null)
  // After a pose was sent the person compares the dot with the real robot, so it is read faster from then on.
  const diagnostics = useRobotDiagnostics(robot.robotCode, baselineAt === null ? SETUP_REFRESH_MS : POSE_WAIT_REFRESH_MS)

  const reportedMs = diagnostics.data?.pose?.capturedAt ? Date.parse(diagnostics.data.pose.capturedAt) : Number.NaN
  const baselineMs = baselineAt ? Date.parse(baselineAt) : Number.NaN
  const waiting = baselineAt !== null && (!Number.isFinite(reportedMs) || (Number.isFinite(baselineMs) && reportedMs <= baselineMs))

  // The position items come from the robot list: read it again as soon as the pose is back, not at its next refresh.
  const reported = baselineAt !== null && !waiting
  useEffect(() => { if (reported) void refreshRobots() }, [reported, refreshRobots])

  const send = (pose: { x: number; y: number; yawDeg: number }, source: InitialPoseSource = 'manual') => {
    mutation.reset()
    const baseline = diagnostics.data?.pose?.capturedAt ?? ''
    mutation.mutate(
      { id: robot.id, robotCode: robot.robotCode, ...pose, ...(source === 'lastSaved' ? { source } : {}) },
      { onSuccess: () => { setPicking(false); setBaselineAt(baseline) } },
    )
  }

  /** Opens or closes the press-and-drag placement on the map. */
  const togglePicking = () => { mutation.reset(); setDraft(null); setPicking(value => !value) }
  const startPicking = () => { mutation.reset(); setDraft(null); setPicking(true) }

  return { mutation, diagnostics, picking, draft, setDraft, waiting, send, togglePicking, startPicking }
}
