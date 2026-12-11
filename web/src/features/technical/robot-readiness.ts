import { formatRelative, formatTime } from '../../components/ui/date-time'
import type { StatusTone } from '../../components/ui/status-tone'
import type { MapVersion, PhysicalRobotOption, RobotReadiness } from './api/technical'
import { mappingStartBlockText, mappingText, runningTourText } from './technical-format'
import { mapShortLabel } from './poi-labels'
import { technicalReturnPath } from './technical-nav'

/**
 * The one chip for "may this robot be used on its map", from the server's readiness; the web never re-derives it.
 * `mapText` names the map with its area key when another area has the same name; else the server's "{area} · v{n}".
 */
export function readinessView(readiness: Pick<RobotReadiness, 'state' | 'mapLabel'>, mapText?: string | null): { tone: StatusTone; label: string } {
  const label = mapText ?? readiness.mapLabel
  if (readiness.state === 'READY') return { tone: 'ok', label: label ? `Sẵn sàng · ${label}` : 'Sẵn sàng' }
  if (readiness.state === 'NOT_READY') return { tone: 'warn', label: 'Chưa sẵn sàng' }
  return { tone: 'muted', label: 'Chưa thiết lập' }
}

/**
 * READY is the server's setup verdict; the robot's own report may still say it cannot drive (not localized, not
 * motion-ready, or no Nav2/LiDAR data yet). Display only (2.7): nothing here changes what the server allows.
 */
export const readyButNotDriving = (readiness: Pick<RobotReadiness, 'state'> | null | undefined, report: { localized: boolean | null; motionReady: boolean | null }) =>
  readiness?.state === 'READY' && (report.localized !== true || report.motionReady !== true)

/** Why a robot's map assignment cannot change right now (running Tour or active scan). */
export const mapBlockedLine = (robot: PhysicalRobotOption) =>
  (robot.currentTourState === 'RUNNING' ? runningTourText.blocked(robot.currentTourName) : null)
  ?? (robot.activeMappingSession ? mappingText.assignLocked : null)

/**
 * Which robot works on a map version: one area holds one robot, so at most one robot is assigned to it, and it is
 * usable only when the server says READY on exactly that version. `assigned` is that robot whatever its state.
 */
export function robotForMap(robots: PhysicalRobotOption[] | undefined, mapVersionId: string | undefined) {
  if (!mapVersionId) return { ready: undefined, assigned: undefined }
  const assigned = robots?.find(robot => !robot.deactivatedAt && robot.assignedMapVersionId === mapVersionId)
  const ready = robots?.find(robot => robot.readiness?.state === 'READY' && robot.readiness.mapVersionId === mapVersionId)
  return { ready, assigned: assigned ?? ready }
}

/**
 * Where to set this robot up; `map` opens the assignment step with that version already chosen, and `returnTo` (a
 * path inside the Technical area only) is where the robot page offers to go back to.
 */
export function robotSetupPath(robotId: string, mapVersionId?: string, returnTo?: string) {
  const back = technicalReturnPath(returnTo)
  return `/technical/robots?robot=${encodeURIComponent(robotId)}${mapVersionId ? `&map=${encodeURIComponent(mapVersionId)}` : ''}${back ? `&returnTo=${encodeURIComponent(back)}` : ''}`
}

/** The robot page with only `returnTo`, when no single robot is preselected for this map. */
export function robotsReturnPath(returnTo?: string) {
  const back = technicalReturnPath(returnTo)
  return back ? `/technical/robots?returnTo=${encodeURIComponent(back)}` : '/technical/robots'
}

/** The return paths of the two forms that send someone to the robot page. */
export const poiReturnPath = (proposalId: string) => `/technical/pois?poi=${encodeURIComponent(proposalId)}`
export const routeReturnPath = (revisionId: string) => `/technical/route-tests?route=${encodeURIComponent(revisionId)}`

/** The sentence of the server's ROBOT_NOT_REPORTING refusal, shown before anyone tries. */
export const notReportingText = (robotCode: string, map: Pick<MapVersion, 'areaName' | 'areaKey' | 'versionNumber'>, duplicates: Set<string> = new Set()) =>
  `Robot ${robotCode} chưa gửi dữ liệu theo bản đồ ${mapShortLabel(map, duplicates)} sau lúc nạp. Chờ MiniPC gửi telemetry rồi bấm Cập nhật trạng thái.`

/**
 * A work item's text. "Lệch cấu hình bản đồ" items name a robot, and the robot's readiness reason says exactly
 * what is wrong, so it replaces the dashboard's own comparison of map keys when the robot list has it.
 */
export function actionItemDescription(item: { type: string; targetId: string | null; description: string }, robots: PhysicalRobotOption[] | undefined) {
  if (item.type !== 'MAP_MISMATCH' || !item.targetId) return item.description
  return robots?.find(robot => robot.id === item.targetId)?.readiness?.reason ?? item.description
}

export const hasMapMismatch = (items: Array<{ type: string }> | undefined) => Boolean(items?.some(item => item.type === 'MAP_MISMATCH'))

/** A robot whose last poll is older than this cannot start a scan (the server's ROBOT_OFFLINE rule). */
export const ROBOT_OFFLINE_AFTER_MS = 30_000

/** "12 giây trước" under a minute, then "3 phút trước", "2 giờ trước". */
export function pollAgo(lastPollAt: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(lastPollAt)) / 1000))
  return seconds < 60 ? `${seconds} giây trước` : formatRelative(lastPollAt, now)
}

/**
 * One robot in the scan picker: selectable with its connection ("online N giây trước", when the server sends
 * `lastPollAt`), or greyed with the reason beside its name. `assigned` rows also offer "Bỏ gán".
 */
export type ScanRobotRow =
  | { selectable: true; online: string | null }
  | { selectable: false; reason: string; assigned: boolean }

/**
 * Who may scan (ADR-0092), only to shape the list; the server checks again on submit. Order: what the robot is busy
 * with, its key, the map it holds, its connection (the 30 s rule, re-judged every second because poll ages move between
 * refetches), then any other refusal the server already gave in `mappingStart`. A deactivated robot is not listed.
 * Without `lastPollAt`/`mappingStart` (older server) a robot is not greyed for its connection.
 */
export function scanRobotRow(robot: PhysicalRobotOption, now: number, assignedMapLabel: () => string): ScanRobotRow | null {
  if (robot.deactivatedAt) return null
  const greyed = (reason: string, assigned = false): ScanRobotRow => ({ selectable: false, reason, assigned })
  if (robot.activeMappingSession) return greyed(mappingText.scanReason.scanning)
  if (robot.currentTourId) return greyed(mappingText.scanReason.in_tour)
  if (robot.credentialStatus !== undefined && robot.credentialStatus !== 'ACTIVE') return greyed(mappingText.scanReason.no_key)
  if (robot.credentialStatus !== 'ACTIVE' || !robot.firstAcceptedSyncAt) return greyed(mappingStartBlockText('ROBOT_CREDENTIAL_NOT_CONFIRMED', null))
  if (robot.assignedMapVersionId) return greyed(mappingText.scanReason.assigned(assignedMapLabel()), true)
  if (robot.lastPollAt !== undefined) {
    if (!robot.lastPollAt) return greyed(mappingText.scanReason.offline(null))
    if (now - Date.parse(robot.lastPollAt) > ROBOT_OFFLINE_AFTER_MS) return greyed(mappingText.scanReason.offline(formatTime(robot.lastPollAt)))
  }
  if (robot.mappingStart && !robot.mappingStart.allowed) {
    const code = robot.mappingStart.reasonCode ?? 'UNKNOWN'
    return greyed(mappingStartBlockText(code, robot.lastPollAt ? pollAgo(robot.lastPollAt, now) : null), code === 'ROBOT_MAP_ASSIGNED')
  }
  return { selectable: true, online: robot.lastPollAt ? pollAgo(robot.lastPollAt, now) : null }
}
