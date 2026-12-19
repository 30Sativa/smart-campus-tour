import { ApiError } from '../../../api/client'
import type { TourBlocker, TourStartCheck } from '../../administration/tours/types'
import { tourError } from '../../administration/tours/tour-messages'

/** A refused READY/Reopen/Start/Next/Retry/End Early/Reconcile, with whatever structured reason the server sent. */
export type OperationRefusal = {
  message: string
  code: string | null
  /** START_/MOVE_PRECONDITION_FAILED and COMMAND_TRANSPORT_DISABLED carry the checks they evaluated. */
  checks: TourStartCheck[] | null
  blockedBy: string[]
  /** READY_PRECONDITION_FAILED lists every failing READY condition. */
  blockers: TourBlocker[]
}

/** ADR-0065 rule 8: every POI ahead is locked, so Next, Resume and Retry are refused until one is unlocked or Skip is used. */
export const ALL_REMAINING_LOCKED_TEXT = 'Mọi điểm còn lại đang tạm khóa. Mở khóa một điểm, hoặc bấm Bỏ qua các điểm còn lại để về điểm kết thúc.'

const MESSAGES: Record<string, string> = {
  STALE_VERSION: 'Tour vừa thay đổi trên máy chủ. Trạng thái mới đã được tải lại, hãy kiểm tra rồi thử lại.',
  READY_PRECONDITION_FAILED: 'Tour chưa đủ điều kiện chốt. Xử lý các mục dưới đây rồi thử lại.',
  START_PRECONDITION_FAILED: 'Máy chủ từ chối bắt đầu vì còn điều kiện chưa đạt. Danh sách điều kiện đã cập nhật.',
  COMMAND_TRANSPORT_DISABLED: 'Máy chủ đang tắt kênh lệnh robot, nên không bắt đầu được. Tour vẫn ở trạng thái đã chốt và không có lệnh nào được tạo.',
  MOVE_PRECONDITION_FAILED: 'Chưa đủ điều kiện để robot di chuyển. Không có lệnh nào được tạo.',
  TOUR_COMMAND_OPEN: 'Robot còn lệnh đang mở. Chờ lệnh hiện tại kết thúc rồi thử lại.',
  ROBOT_CLAIM_FAILED: 'Robot vừa thay đổi đúng lúc bắt đầu nên máy chủ không nhận robot. Tải lại rồi kiểm tra điều kiện.',
  TOUR_STATE_INVALID: 'Tour không còn ở trạng thái cho phép thao tác này. Trạng thái mới đã được tải lại.',
  TOUR_RETRY_NOT_ALLOWED: 'Máy chủ không cho thử lại chặng này: chỉ thử lại được chặng mà robot đã báo thất bại hoặc từ chối. Trạng thái mới đã được tải lại.',
  COMMAND_STATE_INVALID: 'Lệnh không còn ở trạng thái chưa rõ kết quả nên không đối soát được nữa. Trạng thái mới đã được tải lại.',
  IDEMPOTENCY_CONFLICT: 'Yêu cầu trùng mã với một thao tác khác. Tải lại trang rồi thử lại.',
  ALL_REMAINING_STOPS_LOCKED: ALL_REMAINING_LOCKED_TEXT,
  SKIP_NOT_ALLOWED: 'Tuyến cho Viewer chọn điểm tiếp theo chỉ bỏ qua được khi mọi điểm còn lại đang tạm khóa. Trạng thái mới đã được tải lại.',
  STOP_LOCK_INVALID: 'Không khóa hoặc mở khóa được điểm này: điểm đã được tham quan, Tour không còn chạy, hoặc bạn không phải người vận hành. Trạng thái mới đã được tải lại.',
}

/**
 * Refusals whose server sentence carries the facts (the robot and what it lacks; when the Operator was last seen and the
 * configured wait), so it wins; this text is only for a server that sent none.
 */
const SERVER_WORDED: Record<string, string> = {
  ROBOT_NOT_READY_FOR_ROUTE: 'Robot chưa sẵn sàng trên bản đồ của tuyến này. Technical Staff cần kiểm tra triển khai cho robot trên đúng bản đồ.',
  ROBOT_NO_POSE: 'Robot chưa có vị trí trên bản đồ. Technical Staff bật dẫn đường và đặt vị trí ban đầu ở trang Robot.',
  OPERATOR_STILL_CONNECTED: 'Người vận hành vẫn đang kết nối nên bạn chưa kết thúc sớm thay được. Trạng thái mới đã được tải lại.',
}

type Body = { message?: unknown; errors?: { code?: unknown; checks?: unknown; blockedBy?: unknown; blockers?: unknown } }

function parse(error: ApiError): Body {
  try {
    const decoded: unknown = JSON.parse(error.body)
    return decoded && typeof decoded === 'object' ? decoded as Body : {}
  } catch { return {} }
}

const isCheck = (value: unknown): value is TourStartCheck =>
  Boolean(value) && typeof value === 'object' && typeof (value as TourStartCheck).id === 'string' && typeof (value as TourStartCheck).passed === 'boolean'
const isBlocker = (value: unknown): value is TourBlocker =>
  Boolean(value) && typeof value === 'object' && typeof (value as TourBlocker).message === 'string'

/**
 * `operator` words a 403 for the Operator-only actions (Start, Next, Retry, End
 * Early, Reconcile); READY and
 * Reopen are any Staff's, so their 403 means the role.
 */
export function operationRefusal(error: unknown, { operator = false }: { operator?: boolean } = {}): OperationRefusal {
  const empty = { code: null, checks: null, blockedBy: [], blockers: [] }
  if (!(error instanceof ApiError)) return { ...empty, message: tourError(error) }
  if (error.status === 403) return { ...empty, message: operator ? 'Chỉ người vận hành được giao cho Tour mới thao tác được.' : 'Tài khoản không có quyền thao tác Tour này.' }
  if (error.status === 404 && operator) return { ...empty, message: 'Máy chủ không còn thấy Tour hoặc lệnh này. Tải lại trang rồi kiểm tra.' }
  const body = parse(error)
  const errors = body.errors
  const code = typeof errors?.code === 'string' ? errors.code : null
  const checks = Array.isArray(errors?.checks) ? errors.checks.filter(isCheck) : null
  const blockedBy = Array.isArray(errors?.blockedBy) ? errors.blockedBy.filter((id): id is string => typeof id === 'string') : []
  const blockers = Array.isArray(errors?.blockers) ? errors.blockers.filter(isBlocker) : []
  const serverText = typeof body.message === 'string' && body.message.trim() ? body.message : null
  const message = error.status === 409 && code && SERVER_WORDED[code] ? serverText ?? SERVER_WORDED[code]
    : error.status === 409 && code && MESSAGES[code] ? MESSAGES[code] : tourError(error)
  return { message, code, checks, blockedBy, blockers }
}
