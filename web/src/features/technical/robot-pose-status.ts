import { formatDayMonth, formatTime } from '../../components/ui/date-time'
import type { PhysicalRobotOption } from '../robots/api/robots'

type ReportedPose = { capturedAt: string } | null | undefined

/**
 * ADR-0100 update: the robot has a pose on its map since navigation last came on. AMCL gives none until someone places
 * the robot, so an older pose (from before the nav restart) does not count.
 */
export function hasPoseSinceNavOn(robot: Pick<PhysicalRobotOption, 'navActive' | 'navChangedAt'>, pose: ReportedPose, telemetryFresh: boolean): boolean {
  if (!robot.navActive || !pose || !telemetryFresh) return false
  if (!robot.navChangedAt) return true
  const posed = Date.parse(pose.capturedAt)
  const navOn = Date.parse(robot.navChangedAt)
  return !Number.isFinite(navOn) || (Number.isFinite(posed) && posed > navOn)
}

/** "Vị trí: chưa có" / "Vị trí: đã có lúc 07:42", read beside the navigation status of the Map section. */
export function poseStatusText(robot: Pick<PhysicalRobotOption, 'navActive' | 'navChangedAt'>, pose: ReportedPose, telemetryFresh: boolean): string {
  return hasPoseSinceNavOn(robot, pose, telemetryFresh) && pose ? `Vị trí: đã có lúc ${formatTime(pose.capturedAt)}` : 'Vị trí: chưa có'
}

/** "Vị trí lần trước: 17:05 16/12". */
export const savedPoseText = (savedAt: string) => `Vị trí lần trước: ${formatTime(savedAt)} ${formatDayMonth(savedAt)}`
