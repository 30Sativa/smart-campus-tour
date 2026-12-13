import { formatMinutesSeconds, formatTime } from '../../components/ui/date-time'
import type { MappingSessionView } from './api/mapping-sessions'

export type ScanStepState = 'wait' | 'run' | 'done' | 'stopped'
export interface ScanStep { key: string; label: string; state: ScanStepState; meta?: string }

/**
 * The scan's four stages, read off fields the session already carries: the robot took the start command, its first
 * picture came, the scan was ended, the version was saved. The first stage not reached is the one running while the
 * session is open, or the one it stopped at once it was cancelled or failed.
 */
export function scanSteps(session: MappingSessionView): ScanStep[] {
  const saved = session.state === 'COMPLETED'
  const scanned = saved || session.state === 'SAVING'
  const firstPicture = scanned || Boolean(session.firstPreviewAt)
  const accepted = firstPicture || session.robotMapRunning || session.startCommand?.status === 'ACCEPTED'
  const open = session.state === 'RUNNING' || session.state === 'SAVING'
  const reached = [accepted, firstPicture, scanned, saved]
  const current = reached.indexOf(false)
  const firstAfter = session.firstPreviewAt ? (Date.parse(session.firstPreviewAt) - Date.parse(session.startedAt)) / 1000 : null
  const metas = [
    formatTime(session.startedAt),
    firstAfter !== null && firstAfter >= 0 ? `sau ${formatMinutesSeconds(firstAfter)}` : undefined,
    undefined,
    session.resultVersionNumber ? `v${session.resultVersionNumber}` : undefined,
  ]
  return ['Robot nhận lệnh', 'Ảnh đầu tiên', 'Quét khu vực', 'Lưu phiên bản'].map((label, index) => {
    const state: ScanStepState = reached[index] ? 'done' : index === current ? (open ? 'run' : 'stopped') : 'wait'
    return { key: label, label, state, meta: state === 'done' ? metas[index] : undefined }
  })
}
