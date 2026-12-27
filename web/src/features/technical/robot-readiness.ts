import { formatRelative, formatTime } from '../../components/ui/date-time'
import type { StatusTone } from '../../components/ui/status-tone'
import { awaitingMapLabel, runningTourText } from './robot-text'
import { technicalReturnPath } from './technical-nav'
import type { PhysicalRobotOption, RobotReadiness } from '../robots/api/robots'
import type { MapVersion } from '../maps/api/maps'
import { connectionStatusLabel } from '../robots/robot-labels'
import { mapShortLabel } from '../maps/map-labels'
import { mappingStartBlockText, mappingText } from './mapping-text'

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

/**
 * The map page's way into a robot's map: `/technical/robots?robot=<code>&mapVersion=<id>` opens that robot's "Bản đồ"
 * dialog with the version already chosen (the robot page accepts the robot's code or id). Without a robot code, it
 * opens the robot picker with that version pre-selected.
 */
export function robotMapLinkPath(robotCode: string | null | undefined, mapVersionId: string) {
  return robotCode
    ? `/technical/robots?robot=${encodeURIComponent(robotCode)}&mapVersion=${encodeURIComponent(mapVersionId)}`
    : `/technical/robots?mapVersion=${encodeURIComponent(mapVersionId)}`
}

export const isRobotOnline = (robot: Pick<PhysicalRobotOption, 'connectionStatus'>) =>
  robot.connectionStatus === 'CONNECTED'

export function robotOfflineWarning(
  robot: Pick<PhysicalRobotOption, 'connectionStatus' | 'lastSyncReceivedAt' | 'lastPollAt' | 'firstAcceptedSyncAt'>,
): string | null {
  if (robot.connectionStatus === 'CONNECTED' || robot.connectionStatus === 'WRONG_MAP') return null
  const since = robot.lastSyncReceivedAt ?? robot.lastPollAt ?? robot.firstAcceptedSyncAt
  return since ? `Robot mất kết nối từ ${formatTime(since)}` : 'Robot chưa kết nối'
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

/**
 * ADR-0090: a robot with no map sends no telemetry (AWAITING_MAP), so its connection reads "Mất kết nối" although its
 * MiniPC still polls every 0.5 s and takes LoadMap or a scan. True while it has no map and its last poll is recent.
 */
export function isAwaitingMap(robot: Pick<PhysicalRobotOption, 'assignedMapKey' | 'connectionStatus' | 'lastPollAt'>, now = Date.now()) {
  if (robot.assignedMapKey || robot.connectionStatus === 'CONNECTED' || robot.connectionStatus === 'UNCONFIRMED' || !robot.lastPollAt) return false
  return now - Date.parse(robot.lastPollAt) <= ROBOT_OFFLINE_AFTER_MS
}

/** The connection in words, "Chờ gán bản đồ" instead of "Mất kết nối" for a robot waiting for its map. */
export const robotConnectionLabel = (robot: Pick<PhysicalRobotOption, 'assignedMapKey' | 'connectionStatus' | 'lastPollAt'>) =>
  isAwaitingMap(robot) ? awaitingMapLabel : connectionStatusLabel(robot.connectionStatus)

/** "12 giây trước" under a minute, then "3 phút trước", "2 giờ trước". */
export function pollAgo(lastPollAt: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(lastPollAt)) / 1000))
  return seconds < 60 ? `${seconds} giây trước` : formatRelative(lastPollAt, now)
}

/** One reason a robot cannot scan; `assigned` is the one followed by "Bỏ gán", `offline` the connection. */
export type ScanReason = { kind: 'no_key' | 'offline' | 'assigned' | 'scanning' | 'in_tour' | 'other'; text: string }

/**
 * One robot in the scan picker: selectable with its connection ("online N giây trước", when the server sends
 * `lastPollAt`), or greyed with EVERY reason beside its name (joined with " · " by the dialog). `assigned` rows also
 * offer "Bỏ gán".
 */
export type ScanRobotRow =
  | { selectable: true; online: string | null }
  | { selectable: false; reasons: ScanReason[]; reason: string; assigned: boolean }

/** Joins the reasons the way the picker prints them. */
export const scanReasonText = (reasons: ScanReason[]) => reasons.map(item => item.text).join(' · ')

/**
 * Who may scan (ADR-0092), only to shape the list; the server checks again on submit. Every reason is listed, none
 * hidden behind another, in this order: no key · connection (the 30 s rule, re-judged every second because poll ages
 * move between refetches) · the map it holds · scanning · in a Tour. A refusal the server already gave in
 * `mappingStart` is shown only when none of those explains it. A deactivated robot is not listed. Without
 * `lastPollAt`/`mappingStart` (older server) a robot is greyed for its connection only when it never confirmed its key.
 */
export function scanRobotRow(
  robot: PhysicalRobotOption,
  now: number,
  assignedMapLabel: () => string,
  targetAreaKey?: string,
): ScanRobotRow | null {
  if (robot.deactivatedAt) return null
  const reasons: ScanReason[] = []
  if (robot.credentialStatus !== undefined && robot.credentialStatus !== 'ACTIVE') reasons.push({ kind: 'no_key', text: mappingText.scanReason.no_key })
  if (robot.lastPollAt !== undefined && !robot.lastPollAt) reasons.push({ kind: 'offline', text: mappingText.scanReason.offline(null) })
  else if (robot.lastPollAt && now - Date.parse(robot.lastPollAt) > ROBOT_OFFLINE_AFTER_MS) reasons.push({ kind: 'offline', text: mappingText.scanReason.offline(formatTime(robot.lastPollAt)) })
  else if (robot.credentialStatus !== undefined && robot.credentialStatus === 'ACTIVE' && !robot.firstAcceptedSyncAt) reasons.push({ kind: 'offline', text: mappingStartBlockText('ROBOT_CREDENTIAL_NOT_CONFIRMED', null) })
  else if (robot.credentialStatus === undefined && !robot.firstAcceptedSyncAt) reasons.push({ kind: 'offline', text: mappingStartBlockText('ROBOT_CREDENTIAL_NOT_CONFIRMED', null) })
  if (robot.assignedMapVersionId) {
    const sameArea = Boolean(targetAreaKey && robot.assignedAreaKey && robot.assignedAreaKey.toLowerCase() === targetAreaKey.toLowerCase())
    if (sameArea && robot.assignedMapVersionChecked === true) {
      reasons.push({ kind: 'assigned', text: 'đang gán bản đã kiểm, gỡ gán trước' })
    } else if (!sameArea) {
      reasons.push({ kind: 'assigned', text: mappingText.scanReason.assigned(assignedMapLabel()) })
    }
  }
  if (robot.activeMappingSession) reasons.push({ kind: 'scanning', text: mappingText.scanReason.scanning })
  if (robot.currentTourId) reasons.push({ kind: 'in_tour', text: mappingText.scanReason.in_tour })
  if (!reasons.length && robot.mappingStart && !robot.mappingStart.allowed) {
    const code = robot.mappingStart.reasonCode ?? 'UNKNOWN'
    const sameUnchecked = code === 'ROBOT_MAP_ASSIGNED'
      && Boolean(targetAreaKey && robot.assignedAreaKey && robot.assignedAreaKey.toLowerCase() === targetAreaKey.toLowerCase())
      && robot.assignedMapVersionChecked === false
    if (!sameUnchecked) {
      reasons.push({ kind: code === 'ROBOT_MAP_ASSIGNED' ? 'assigned' : 'other', text: mappingStartBlockText(code, robot.lastPollAt ? pollAgo(robot.lastPollAt, now) : null) })
    }
  }
  if (reasons.length) return { selectable: false, reasons, reason: scanReasonText(reasons), assigned: reasons.some(item => item.kind === 'assigned') }
  return { selectable: true, online: robot.lastPollAt ? pollAgo(robot.lastPollAt, now) : null }
}
