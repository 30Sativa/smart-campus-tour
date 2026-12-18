import type { RealtimeConnectionState } from '../../../api/contracts/staff-realtime'
import { CAMPUS_TIME_ZONE } from '../../../components/ui/date-time'
import type { StatusTone } from '../../../components/ui/status-tone'
import type { RunningTour } from '../operations/hooks'
import { statusInfo } from '../status'
import type { RealRobotView } from './fleet-twin'

/**
 * What the Staff Digital Twin dashboard counts around the 3D view, from the physical robots only
 * (`realRobotViews`): simulated robots never reach these values.
 */
export type FleetBucket = 'touring' | 'ready' | 'attention' | 'offline'

export const FLEET_BUCKETS: ReadonlyArray<{ key: FleetBucket; label: string; color: string }> = [
  { key: 'touring', label: 'Đang chạy Tour', color: '#3b82f6' },
  { key: 'ready', label: 'Sẵn sàng', color: '#22c55e' },
  { key: 'attention', label: 'Cần chú ý', color: '#f59e0b' },
  { key: 'offline', label: 'Mất tín hiệu', color: '#64748b' },
]

const ATTENTION = new Set(['fault', 'maintenance', 'needsassistance', 'paused', 'error', 'emergency'])

/** A robot without a fresh pose is "Mất tín hiệu" whatever else it reported; then a problem, then its Tour. */
export function bucketOf(view: RealRobotView): FleetBucket {
  if (!view.robot.pose || view.stale) return 'offline'
  if (ATTENTION.has(view.status.key.toLowerCase())) return 'attention'
  return view.tour ? 'touring' : 'ready'
}

export function fleetCounts(views: RealRobotView[]): Record<FleetBucket, number> {
  const counts: Record<FleetBucket, number> = { touring: 0, ready: 0, attention: 0, offline: 0 }
  for (const view of views) counts[bucketOf(view)] += 1
  return counts
}

export type FleetAlert = { id: string; robotId: string; text: string; tone: Extract<StatusTone, 'warn' | 'danger'> }

/** One line per robot problem, the most urgent first. */
export function fleetAlerts(views: RealRobotView[]): FleetAlert[] {
  const alerts: FleetAlert[] = []
  for (const { robot, stale, status } of views) {
    const add = (key: string, text: string, tone: FleetAlert['tone']) => alerts.push({ id: `${robot.id}:${key}`, robotId: robot.id, text, tone })
    if (robot.faultCode) add('fault', `Lỗi thiết bị ${robot.faultCode}`, 'danger')
    if (status.key === 'needsassistance') add('assist', 'Tour cần hỗ trợ', 'danger')
    if (robot.needsCheck) add('check', 'Cần Kỹ thuật kiểm tra', 'warn')
    if (!robot.pose) add('pose', 'Chưa gửi vị trí', 'warn')
    else if (stale) add('stale', 'Mất tín hiệu vị trí', 'warn')
    if (robot.pose && robot.localized === false) add('localized', 'Chưa định vị trên bản đồ', 'warn')
  }
  return alerts.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'danger' ? -1 : 1))
}

export const CONNECTION_TEXT: Record<RealtimeConnectionState, { label: string; tone: StatusTone }> = {
  connected: { label: 'Trực tiếp', tone: 'ok' },
  connecting: { label: 'Đang kết nối', tone: 'warn' },
  reconnecting: { label: 'Đang kết nối lại', tone: 'warn' },
  disconnected: { label: 'Mất kết nối', tone: 'danger' },
}

/** The running Tour's situation in words: "Bình thường", "Tạm dừng", "Cần hỗ trợ". */
export function tourSituation(item: RunningTour): { label: string; tone: StatusTone } {
  const status = item.execution?.operationalStatus
  return status ? statusInfo(status.replace(/_/g, '')) : { label: 'Đang chạy', tone: 'info' }
}

/** What a robot looks like to the event log: its state in words and its Tour. */
export type FleetLogState = Record<string, { state: string; tour: string | null }>
export type FleetEvent = { id: string; at: number; robotId: string; text: string }

export function fleetLogState(views: RealRobotView[]): FleetLogState {
  return Object.fromEntries(views.map(({ robot, stale, status, tour }) => [robot.id, {
    state: !robot.pose ? 'Chưa gửi vị trí' : stale ? 'Mất tín hiệu' : status.label,
    tour: tour?.name ?? null,
  }]))
}

/**
 * The changes between two readings, as lines of the event log. It only knows what this page saw while it was
 * open: it is not the Tour log and nothing is stored.
 */
export function fleetEvents(before: FleetLogState | null, after: FleetLogState, at: number): Omit<FleetEvent, 'id'>[] {
  const events: Omit<FleetEvent, 'id'>[] = []
  for (const [robotId, now] of Object.entries(after)) {
    const was = before?.[robotId]
    if (!was) { events.push({ at, robotId, text: `${robotId} báo về · ${now.state}` }); continue }
    if (was.tour !== now.tour) events.push({ at, robotId, text: now.tour ? `${robotId} nhận Tour "${now.tour}"` : `${robotId} xong Tour "${was.tour}"` })
    if (was.state !== now.state) events.push({ at, robotId, text: `${robotId}: ${was.state} → ${now.state}` })
  }
  for (const robotId of Object.keys(before ?? {})) if (!after[robotId]) events.push({ at, robotId, text: `${robotId} không còn báo về` })
  return events
}

/** "16:05:09" in the console's time zone. */
export const clockText = (at: number) => new Date(at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: CAMPUS_TIME_ZONE })
