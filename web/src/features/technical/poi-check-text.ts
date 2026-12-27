import { ApiError, apiErrorDetail } from '../../api/client'
import { errorText } from '../../api/error-text'
import { readinessRefusalText } from './deployment-text'
import { yawDegreesText } from '../maps/raster/occupancy-grid'

export type PoiVerifyErrors = { robotCode?: string; reason?: string; evidenceNote?: string; form?: string }

const poiVerifyConflicts: Record<string, PoiVerifyErrors> = {
  STALE_VERSION: { form: 'POI vừa được Staff thay đổi. Đóng cửa sổ này và mở lại để kiểm tra phiên bản mới nhất.' },
  IDEMPOTENCY_CONFLICT: { form: 'Yêu cầu này đã được gửi với nội dung khác. Đóng cửa sổ này và mở lại.' },
}

/**
 * Vietnamese, field-level text for a refused POI result. The handler's own
 * PASS/FAIL rule refusals reach the wire as the generic 400 with an empty
 * `errors` map, so that case can only be explained by restating the rule.
 */
export function poiVerifyErrors(error: unknown): PoiVerifyErrors {
  if (!(error instanceof ApiError)) return { form: errorText(error) }
  let payload: { message?: unknown; errors?: unknown } = {}
  try { payload = JSON.parse(error.body) as typeof payload } catch { /* Non-JSON responses use the status below. */ }
  const message = typeof payload.message === 'string' ? payload.message : ''
  const errors = typeof payload.errors === 'object' && payload.errors !== null ? payload.errors as Record<string, unknown> : {}
  if (error.status === 409) {
    const notReady = readinessRefusalText(error)
    if (notReady) return { robotCode: notReady }
    if (typeof errors.code === 'string' && poiVerifyConflicts[errors.code]) return poiVerifyConflicts[errors.code]
    if (message.includes('already exists')) return { form: 'Phiên bản POI này đã có kết quả kiểm chứng. Đóng cửa sổ này để tải lại danh sách.' }
  }
  if (error.status === 404 && message.toLowerCase().includes('robot')) return { robotCode: 'Robot này không còn trong danh sách đã đăng ký. Chọn robot khác.' }
  if (error.status !== 400) return { form: errorText(error) }
  const detail = apiErrorDetail(error)
  if (detail) return { form: detail }
  const mapped: PoiVerifyErrors = {}
  for (const field of Object.keys(errors).map(name => name.toLowerCase())) {
    if (field.includes('robotcode')) mapped.robotCode = 'Chọn robot vật lý đã kiểm tra.'
    else if (field.includes('evidencenote')) mapped.evidenceNote = 'Nhập ghi chú bằng chứng, tối đa 2000 ký tự.'
    else if (field.includes('reason')) mapped.reason = 'Lý do không đạt tối đa 1000 ký tự.'
  }
  return Object.keys(mapped).length ? mapped : { form: 'Máy chủ từ chối kết quả này. Đạt cần đủ cả bốn mục; Không đạt cần lý do và ít nhất một mục chưa đạt.' }
}

/** A signed number as printed: the typographic minus reads better than a hyphen beside "m" and "°". */
const signed = (value: number | string) => String(value).replace('-', '−')

/** "x 10.25 m · y −8.73 m · hướng −69.3°": a POI pose with the heading in degrees, as Staff set it on their form. */
export const poiPoseText = (pose: { x: number; y: number; yaw: number }) =>
  `x ${signed(pose.x)} m · y ${signed(pose.y)} m · hướng ${signed(yawDegreesText(pose.yaw))}°`

/** "10.25 -8.73 -1.2043": x, y and yaw in radians, separated by spaces, to paste into RViz or a robot tool. */
export const poiPoseCopyText = (pose: { x: number; y: number; yaw: number }) => `${pose.x} ${pose.y} ${pose.yaw}`

/** The Technical POI verification page (round 7: words a newcomer reads without asking). */
export const poiVerifyText = {
  yawRadians: (yaw: number) => `yaw ${yaw} rad`,
  copyPose: 'Sao chép pose',
  copiedPose: 'Đã sao chép pose',
  copyPoseDetail: 'x y yaw (rad), dán được vào RViz hoặc công cụ trên robot.',
  mapCaption: 'Vị trí và hướng robot cần dừng tại POI này.',
  noReadyRobot: 'Chưa có robot sẵn sàng trên bản đồ này',
  /** A rejected revision Technical has nothing to do with until Staff sends a new one. */
  failWaitingStaff: 'Không đạt · chờ Staff',
  failWaitingStaffTitle: 'POI không đạt, chờ Staff gửi lại',
  failWaitingStaffEmpty: 'Chưa có POI không đạt đang chờ Staff',
  failWaitingStaffIntro: 'Kỹ thuật không cần làm gì cho tới khi Staff gửi lại.',
  /** A revision Staff sent again after a FAIL: it is back in the queue for Technical. */
  resentAfterFail: 'Gửi lại sau lần không đạt',
  currentResult: 'Kết quả hiện tại',
  /** Matches failReasonHint and the server: a new revision may keep the same pose after a FAIL. */
  recordedResultFinal: 'Kết quả đã ghi không sửa hay thu hồi được. Muốn kiểm tra lại, Staff gửi lại một phiên bản mới: POI đặt sai thì sửa vị trí, hướng, camera hoặc bản đồ; lỗi do robot thì sửa robot rồi báo Staff bấm “Gửi kiểm lại cùng vị trí”. POI sẽ quay về Chờ kiểm chứng.',
  failReasonHint: 'Staff sẽ thấy lý do này, sửa POI và gửi lại phiên bản mới. Nếu lỗi do robot (định vị, dừng), sửa robot rồi báo Staff bấm “Gửi kiểm lại cùng vị trí”.',
  /** A revision with no submit time: imported from a robot pose file, or recorded before submit times were kept. */
  noSubmitTime: (imported: boolean) => imported ? 'Nhập từ file' : 'Không có thời điểm gửi (dữ liệu cũ)',
}
