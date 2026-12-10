import { formatMinutesSeconds, formatTime } from '../../components/ui/date-time'
import type { MappingSessionView } from './api/mapping-sessions'
import { mappingCommandFailureText, mappingText } from './technical-format'
import { pollAgo } from './robot-readiness'

/** How long the start command may wait for the MiniPC before the line turns to a warning. */
export const START_COMMAND_WARN_MS = 60_000
/** The MiniPC polls every few seconds; no poll for this long means the connection is lost. */
export const SCAN_POLL_LOST_MS = 30_000
/** A running scan whose picture has not changed for this long: the robot stands still. */
export const SCAN_IDLE_MS = 30_000

const COMMAND_WAITING = new Set(['PENDING', 'DELIVERED'])
const COMMAND_RUNNING = new Set(['PENDING', 'DELIVERED', 'ACCEPTED'])
const COMMAND_FAILED = new Set(['FAILED', 'REJECTED', 'EXPIRED', 'CANCELLED'])

export type ScanStatusKind = 'start_failed' | 'lost' | 'saving' | 'waiting_command' | 'waiting_robot' | 'enabling' | 'idle' | 'scanning'

/** A hint under a bad status; `command` is printed as code between the two halves. */
export type ScanStatusHint = { before: string; command?: string; after?: string }

export type ScanStatusLine = { kind: ScanStatusKind; text: string; tone: 'info' | 'warn' | 'danger'; hint: ScanStatusHint | null }

const seconds = (ms: number) => Math.max(0, Math.floor(ms / 1000))
const since = (value: string, now: number) => now - Date.parse(value)
const duration = (ms: number) => {
  const s = seconds(ms)
  return s < 60 ? `${s} giây` : s < 3600 ? `${Math.floor(s / 60)} phút` : `${Math.floor(s / 3600)} giờ`
}
const squareMetres = (cells: number, resolution: number) =>
  (cells * resolution * resolution).toLocaleString('vi-VN', { maximumFractionDigits: cells * resolution * resolution < 10 ? 1 : 0 })

/**
 * The one line that says how an open scan is going, with what to do when it goes wrong. When several hold at once the
 * first wins: start failed > MiniPC lost > saving > waiting for the MiniPC > robot enabling the scan > standing still >
 * scanning (a save cannot finish once the MiniPC stops polling, so lost outranks saving). Null only for a finished
 * session, whose own notice says how it ended. Without a start command (an older server, or the live fields still
 * null for a moment after the server restarts) the line falls back to the earlier way: "Đang chờ robot" counted from
 * the start until the first picture, then scanning.
 */
export function scanStatusLine(session: MappingSessionView, now: number): ScanStatusLine | null {
  if (session.state !== 'RUNNING' && session.state !== 'SAVING') return null
  const start = session.startCommand
  if (start && COMMAND_FAILED.has(start.status) && start.failureReason === 'BAD_COMMAND') {
    // The bridge could not read the command at all: retrying the same bridge cannot help.
    return { kind: 'start_failed', tone: 'danger', text: 'Không bật được chế độ quét: lệnh không hợp lệ', hint: { before: 'Cập nhật bridge trên MiniPC rồi bắt đầu lại.' } }
  }
  if (start && COMMAND_FAILED.has(start.status)) {
    return { kind: 'start_failed', tone: 'danger', text: `Không bật được chế độ quét: ${mappingCommandFailureText(start.failureReason || start.status)}`, hint: { before: 'Hủy phiên rồi bắt đầu lại.' } }
  }
  if (session.lastPollAt && since(session.lastPollAt, now) > SCAN_POLL_LOST_MS) {
    return {
      kind: 'lost', tone: 'danger',
      text: `Mất kết nối với MiniPC từ ${formatTime(session.lastPollAt)} (${duration(since(session.lastPollAt, now))})`,
      hint: { before: 'Hủy phiên rồi bắt đầu lại.' },
    }
  }
  if (session.state === 'SAVING' || (session.stopCommand && COMMAND_RUNNING.has(session.stopCommand.status))) {
    return { kind: 'saving', tone: 'info', text: 'Đang lưu và tải bản đồ lên', hint: null }
  }
  if (!start && !session.firstPreviewAt) {
    const waited = since(session.startedAt, now)
    const late = waited >= START_COMMAND_WARN_MS
    return {
      kind: 'waiting_robot', tone: late ? 'warn' : 'info', text: `Đang chờ robot (${formatMinutesSeconds(seconds(waited))})`,
      hint: late ? { ...mappingText.noPreviewAfterMinute } : null,
    }
  }
  if (start && COMMAND_WAITING.has(start.status)) {
    const waited = since(session.startedAt, now)
    const late = waited > START_COMMAND_WARN_MS
    return {
      kind: 'waiting_command', tone: late ? 'warn' : 'info', text: `Chờ MiniPC nhận lệnh (${seconds(waited)} giây)`,
      hint: late ? { before: 'Kiểm', command: 'robot fleet status', after: 'trên MiniPC.' } : null,
    }
  }
  if (!session.firstPreviewAt) return { kind: 'enabling', tone: 'info', text: 'Robot đang bật chế độ quét', hint: null }
  if (session.lastMapChangeAt && since(session.lastMapChangeAt, now) > SCAN_IDLE_MS) {
    return { kind: 'idle', tone: 'warn', text: 'Robot đứng yên quá 30 giây, bản đồ không thay đổi', hint: { before: 'Lái robot tiếp bằng teleop trên MiniPC.' } }
  }
  const parts = ['Đang quét']
  if (session.lastPreviewAt) parts.push(`ảnh mới ${pollAgo(session.lastPreviewAt, now)}`)
  if (session.knownCells != null && session.resolution) parts.push(`đã quét ${squareMetres(session.knownCells, session.resolution)} m²`)
  return { kind: 'scanning', tone: 'info', text: parts.join(' · '), hint: null }
}

/**
 * Where the robot sits on the preview picture, in percent of its width and height (so it follows the shown size), and
 * the arrow's turn in degrees. Pixel x = (x − originX) / resolution / cellsPerPixel; the picture's row 0 is the top while
 * map y grows upwards, so y = height − (y − originY) / resolution / cellsPerPixel and the heading turns the other way.
 * Null while the server sends no pose or no grid placement (an older robot), or the robot is off the picture.
 */
export function poseOnPreview(session: MappingSessionView): { left: number; top: number; rotate: number } | null {
  const { robotPose: pose, previewImage: image, resolution } = session
  if (!pose || !image || !resolution || image.originX == null || image.originY == null || !image.cellsPerPixel || !image.width || !image.height) return null
  const metresPerPixel = resolution * image.cellsPerPixel
  const left = ((pose.x - image.originX) / metresPerPixel / image.width) * 100
  const top = ((image.height - (pose.y - image.originY) / metresPerPixel) / image.height) * 100
  if (left < 0 || left > 100 || top < 0 || top > 100) return null
  return { left, top, rotate: -(pose.yaw * 180) / Math.PI }
}
