import { errorText, apiErrorCode, serverMessage } from '../../api/error-text'
import type { PhysicalRobotOption } from '../robots/api/robots'

/**
 * Step 3 of the robot setup (round 5, W1). A check recorded before the current assignment no longer counts: the robot
 * moved away and back, so it is said as history to redo, never as done. `at` is null when the server no longer sends
 * that check's time (it then names both times in `readiness.detail`).
 */
export const deploymentStepText = {
  previous: (passed: boolean, at: string | null) => `Lần trước: ${passed ? 'Đạt' : 'Không đạt'}${at ? ` ${at}` : ''}`,
  beforeAssignment: (at: string | null, assignedAt: string) => `Lần trước: Đạt${at ? ` ${at}` : ''}, trước lần gán ${assignedAt}. Cần kiểm lại.`,
  /** The monitoring page's "Kiểm tra triển khai" row for the same case (2.1). */
  monitoringBeforeAssignment: (assignedAt: string) => `Đạt, trước lần gán ${assignedAt}. Cần kiểm lại.`,
}

/** Step 4 in the words of the 08/12 brief: one on-site tick, PASS as the main button, FAIL as the secondary one. */
export const deploymentFormText = {
  subtitle: 'Ghi PASS ở đây là duyệt bản đồ: phiên bản này thành Đã kiểm và dùng được cho POI, Tour.',
  guide: 'Đứng cạnh robot, so vị trí thật với chấm robot trên bản đồ. Khớp thì tick và ghi PASS; lệch thì ghi FAIL kèm mô tả.',
  tick: 'Bản đồ sạch, đúng khu vực, và robot đứng đúng vị trí trên bản đồ (đã đối chiếu tại chỗ)',
  note: 'Ghi chú',
  failReason: 'Lý do FAIL',
  pass: 'Ghi PASS',
  fail: 'Ghi FAIL',
  /** The server needs a note; a PASS without one records what the tick confirmed. */
  passNote: 'Đã đối chiếu tại chỗ: bản đồ sạch, đúng khu vực, và robot đứng đúng vị trí trên bản đồ.',
}

/**
 * Refusals that mean "this robot is not ready on this map". The server's sentence names the robot, the map and the
 * missing condition, so it is shown as is; the fixed text is only for an older server that sent none.
 */
const readinessRefusals: Record<string, string> = {
  ROBOT_MAP_NOT_ASSIGNED: 'Robot không đang gán bản đồ này. Đổi bản đồ cho robot ở trang Robot trước khi ghi kiểm tra triển khai.',
  ROBOT_NOT_REPORTING: 'Robot chưa gửi dữ liệu theo bản đồ đang gán sau lúc nạp. Chờ MiniPC gửi telemetry rồi bấm Cập nhật trạng thái.',
  MAP_NOT_LOADED: 'Robot chưa nạp bản đồ này sau lần gán gần nhất. Chờ robot tự nạp hoặc bấm Nạp lại.',
  MAP_LOAD_PENDING: 'Robot đang nạp bản đồ. Chờ robot nạp xong rồi ghi kiểm tra triển khai.',
  MAP_LOAD_FAILED: 'Robot nạp bản đồ thất bại. Bấm Nạp lại ở mục Bản đồ rồi thử lại.',
  MAP_NOT_DEPLOYED: 'Robot chưa sẵn sàng trên bản đồ của POI này. Mở thiết lập robot để xem lý do.',
  ROBOT_NOT_READY_FOR_ROUTE: 'Robot chưa sẵn sàng trên bản đồ của tuyến này. Mở thiết lập robot để xem lý do.',
  ROBOT_CONNECTION_UNCONFIRMED: 'Robot này chưa xác nhận kết nối. Chạy dịch vụ Fleet Sync bằng khóa hiện tại, bấm Cập nhật trạng thái rồi thử lại.',
  MAP_NOT_CURRENTLY_DEPLOYED: 'Robot chưa sẵn sàng trên bản đồ và checksum của phiên bản tuyến này. Mở thiết lập robot để xem lý do.',
  ROBOT_DEPLOYMENT_CHECK_REQUIRED: 'Robot chưa có kiểm tra triển khai đạt trên bản đồ đang gán.',
  ROBOT_DEACTIVATED: 'Robot đã ngừng sử dụng.',
}

const mapLoadErrorLabels: Record<string, string> = {
  DOWNLOAD_FAILED: 'Không tải được gói bản đồ',
  CHECKSUM_MISMATCH: 'Checksum gói bản đồ không khớp',
  NAV_START_FAILED: 'Không khởi động lại được Nav2',
  CONFIG_WRITE_FAILED: 'Không ghi được cấu hình trên MiniPC',
  LOAD_TIMEOUT: 'Quá thời gian chờ robot nạp bản đồ',
}

export function mapLoadErrorLabel(code: string | null | undefined): string {
  if (!code) return 'Lỗi không xác định'
  return mapLoadErrorLabels[code] ?? code
}

/**
 * ADR-0090: human-readable map self-load status line for the Robot setup box:
 * "Chưa gán bản đồ" -> "Đang nạp bản đồ vN" -> "Đã nạp vN lúc HH:mm" or "Nạp thất bại: <lý do>".
 */
/** How long a delivered LoadMap may take before step 3 says it is too slow and offers Nạp lại (the robot's 10 minutes). */
export const MAP_LOAD_SLOW_MS = 10 * 60 * 1000

/** A delivered LoadMap still open past MAP_LOAD_SLOW_MS. */
export const mapLoadTooSlow = (robot: Pick<PhysicalRobotOption, 'mapLoad'>, now: number) => {
  const load = robot.mapLoad
  return load?.state === 'LOADING' && Boolean(load.openCommandDeliveredAt) && now - Date.parse(load.openCommandDeliveredAt!) > MAP_LOAD_SLOW_MS
}

export function mapLoadStatusText(robot: Pick<PhysicalRobotOption, 'assignedMapVersionId' | 'assignedVersionNumber' | 'mapLoad'>, formatTime: (iso: string) => string,
  now: number = Date.now()): string {
  if (!robot.assignedMapVersionId) return 'Chưa gán bản đồ'
  const version = robot.assignedVersionNumber != null ? `v${robot.assignedVersionNumber}` : 'bản đồ'
  const load = robot.mapLoad
  if (!load) return `Chưa nạp bản đồ ${version}`
  if (load.state === 'LOADING') {
    const delivered = load.openCommandDeliveredAt
    if (!delivered) return `Đang nạp bản đồ ${version}`
    return mapLoadTooSlow(robot, now)
      ? `Nạp quá lâu: bản đồ ${version} giao lúc ${formatTime(delivered)}. Bấm Nạp lại.`
      : `Đang nạp bản đồ ${version} (giao lúc ${formatTime(delivered)})`
  }
  if (load.state === 'LOADED') {
    return load.mapLoadedAt ? `Đã nạp ${version} lúc ${formatTime(load.mapLoadedAt)}` : `Đã nạp ${version}`
  }
  if (load.state === 'FAILED') return `Nạp thất bại: ${mapLoadErrorLabel(load.lastErrorCode)}`
  return `Chưa nạp bản đồ ${version}`
}

/** Vietnamese text for a readiness refusal, or null when the error is something else. */
export function readinessRefusalText(error: unknown): string | null {
  const code = apiErrorCode(error)
  if (!code || !readinessRefusals[code]) return null
  return serverMessage(error) ?? readinessRefusals[code]
}

/** A refused deployment check: the robot must hold this map, and a pass needs live data on it. */
export const deploymentErrorText = (error: unknown) => readinessRefusalText(error) ?? errorText(error)
