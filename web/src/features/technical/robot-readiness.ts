import { formatRelative } from '../../components/ui/date-time'
import type { StatusTone } from '../../components/ui/status-tone'
import type { MapVersion, PhysicalRobotOption, RobotReadiness } from './api/technical'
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

export type ScanRobotEligibility = 'eligible' | 'assigned' | 'scanning' | 'in_tour' | 'not_connected'

/**
 * Who may scan (ADR-0092 rules), only to shape the list: in use, connected with its current key, no map, no Tour and
 * no scan. Active robots that cannot scan stay listed greyed with a short reason; a connected robot holding a map
 * offers "Bỏ gán" inline so it becomes selectable without closing the box. The server checks again on submit.
 */
export function scanEligibility(robot: PhysicalRobotOption): ScanRobotEligibility | null {
  if (robot.deactivatedAt) return null
  if (robot.activeMappingSession) return 'scanning'
  if (robot.currentTourId) return 'in_tour'
  if (robot.credentialStatus !== 'ACTIVE' || !robot.firstAcceptedSyncAt) return 'not_connected'
  if (robot.assignedMapVersionId) return 'assigned'
  return 'eligible'
}

/** A robot whose last poll is older than this cannot start a scan (the server's ROBOT_OFFLINE rule). */
export const ROBOT_OFFLINE_AFTER_MS = 30_000

/** "12 giây trước" under a minute, then "3 phút trước", "2 giờ trước". */
export function pollAgo(lastPollAt: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(lastPollAt)) / 1000))
  return seconds < 60 ? `${seconds} giây trước` : formatRelative(lastPollAt, now)
}

/**
 * The connection beside a robot's name in the scan picker, from `lastPollAt`: online with its age, or offline when
 * there is no poll or it is older than 30 s. Null when the server does not send `lastPollAt` (nothing is shown).
 */
export function robotConnection(robot: Pick<PhysicalRobotOption, 'lastPollAt'>, now: number): { online: boolean; ago: string | null } | null {
  if (robot.lastPollAt === undefined) return null
  if (!robot.lastPollAt) return { online: false, ago: null }
  return { online: now - Date.parse(robot.lastPollAt) <= ROBOT_OFFLINE_AFTER_MS, ago: pollAgo(robot.lastPollAt, now) }
}

/**
 * Why "Bắt đầu quét" stays grey for this robot, as a server code, or null when nothing blocks it. The server's
 * `mappingStart` is the source; the 30 s offline rule is also judged here, because the poll ages between refetches.
 * Neither field from an older server: nothing is blocked here and the server still checks on submit.
 */
export function mappingStartBlock(robot: Pick<PhysicalRobotOption, 'lastPollAt' | 'mappingStart'>, now: number): string | null {
  if (robot.mappingStart && !robot.mappingStart.allowed) return robot.mappingStart.reasonCode ?? 'UNKNOWN'
  const connection = robotConnection(robot, now)
  if (connection && !connection.online) return 'ROBOT_OFFLINE'
  return null
}
