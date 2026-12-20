import type { AuditLogEntry } from './audit-api'

/**
 * Vietnamese names for audit actions. Filters send the code; people read the label.
 *
 * Keeping the list complete: `audit-labels.test.ts` scans `backend/src` for every
 * action code written to the audit log (see `backend-audit-codes.ts`) and fails,
 * naming each code that has no label here. When it fails, add the code to the
 * group it belongs to below. To check by hand:
 *   cd web && npx vitest run src/features/administration/audit
 * Codes the scanner cannot see because the backend builds them at runtime are
 * listed here by hand: `INVITATION_` + operation (backend `ManageInvitationCommand`),
 * and `PASSWORD_RESET_BY_ADMIN` (POST /api/admin/accounts/{id}/reset-password,
 * added on the account branch). `TOUR_CREATED_SHORT_NOTICE` and `TOUR_COMPLETED`
 * are Tour events today, not audit rows; they keep a label so a later audit row
 * never reads as unknown.
 */
export const AUDIT_ACTION_GROUPS: { label: string; actions: Record<string, string> }[] = [
  { label: 'Tài khoản', actions: {
    ACCOUNT_CREATED: 'Tạo tài khoản', ACCOUNT_UPDATED: 'Sửa tài khoản', ACCOUNT_DEACTIVATED: 'Khóa tài khoản',
    ACCOUNT_REACTIVATED: 'Mở lại tài khoản', PROFILE_UPDATED: 'Sửa hồ sơ cá nhân', AVATAR_UPDATED: 'Đổi ảnh đại diện', AVATAR_REMOVED: 'Bỏ ảnh đại diện', PASSWORD_CHANGED: 'Đổi mật khẩu',
    PASSWORD_RESET_BY_ADMIN: 'Admin đặt lại mật khẩu',
  } },
  { label: 'Tour', actions: {
    TOUR_CREATED: 'Tạo Tour', TOUR_CREATED_SHORT_NOTICE: 'Tạo Tour nhanh', TOUR_UPDATED: 'Sửa Tour',
    TOUR_CAPACITY_CHANGED: 'Đổi sức chứa Tour', TOUR_OPERATOR_CHANGED: 'Đổi người vận hành Tour',
    TOUR_READY: 'Chốt Tour', TOUR_REOPENED: 'Mở lại Tour để sửa', TOUR_CANCELLED: 'Hủy Tour',
    TOUR_REGISTRATION_CANCELLED: 'Hủy đăng ký do hủy Tour', TOUR_INVITATION_REVOKED: 'Thu hồi lời mời do hủy Tour',
    TOUR_NARRATION_REFRESHED: 'Cập nhật lời thuyết minh cho Tour',
  } },
  { label: 'Vận hành Tour', actions: {
    TOUR_STARTED: 'Bắt đầu Tour', TOUR_NEXT: 'Sang điểm dừng tiếp theo', TOUR_LEG_RETRIED: 'Thử lại chặng di chuyển',
    TOUR_CONTINUED_AFTER_RESTART: 'Tiếp tục Tour sau khi máy chủ khởi động lại',
    TOUR_PAUSE: 'Tạm dừng chặng di chuyển', TOUR_SKIP: 'Bỏ qua điểm dừng',
    COMMAND_RECONCILED: 'Đóng lệnh robot chưa rõ kết quả', TOUR_ENDED_EARLY: 'Kết thúc Tour sớm', TOUR_COMPLETED: 'Hoàn thành Tour',
    ROBOT_DISPATCH_CHANGED: 'Cho phép hoặc dừng điều phối robot', ROBOT_INSPECTION_RELEASED: 'Trả robot sau kiểm tra tại chỗ',
  } },
  { label: 'Lịch vận hành', actions: {
    SCHEDULE_BLOCK_CREATED: 'Khoá ngày hoặc ca', SCHEDULE_BLOCK_REMOVED: 'Gỡ khoá ngày hoặc ca',
  } },
  { label: 'Đăng ký đoàn', actions: {
    REGISTRATION_SUBMITTED: 'Gửi đăng ký', REGISTRATION_RESUBMITTED: 'Gửi lại đăng ký', REGISTRATION_UPDATED: 'Sửa đăng ký',
    REGISTRATION_APPROVED: 'Duyệt đăng ký', REGISTRATION_REJECTED: 'Từ chối đăng ký', REGISTRATION_CANCELLED: 'Hủy đăng ký',
    REGISTRATION_EXPIRED: 'Hết hạn duyệt đăng ký',
    PERSONAL_DATA_ERASED: 'Xoá dữ liệu cá nhân sau Tour',
    ROSTER_ROW_ACCEPTED: 'Duyệt dòng danh sách', ROSTER_ROW_REJECTED: 'Từ chối dòng danh sách',
    ROSTER_PENDING_EXPIRED: 'Hết hạn dòng và yêu cầu chưa duyệt',
    ROSTER_EMAIL_CHANGE_REQUESTED: 'Yêu cầu đổi email', ROSTER_EMAIL_CHANGE_ACCEPTED: 'Duyệt yêu cầu đổi email',
    ROSTER_EMAIL_CHANGE_REJECTED: 'Từ chối yêu cầu đổi email', ROSTER_EMAIL_CORRECTED: 'Sửa email danh sách',
  } },
  { label: 'Lời mời', actions: {
    // `INVITATION_` + operation, built at runtime by the backend.
    INVITATION_ISSUE: 'Phát hành lời mời cho đoàn', INVITATION_RESEND: 'Gửi lại email lời mời',
    INVITATION_REISSUE: 'Cấp lại mã truy cập', INVITATION_REVOKE: 'Thu hồi lời mời',
    INVITATION_ISSUED: 'Tạo lời mời', INVITATION_ENTERED: 'Học sinh vào Tour lần đầu',
    INVITATION_REVOKED_BY_REGISTRATION_CANCEL: 'Thu hồi lời mời do hủy đăng ký',
    INVITATION_REVOKED_BY_ROSTER_REMOVAL: 'Thu hồi lời mời do bỏ khỏi danh sách',
  } },
  { label: 'Email', actions: {
    EMAIL_SEND_REQUESTED: 'Xếp hàng email lời mời', EMAIL_SEND_STARTED: 'Bắt đầu gửi email lời mời',
    EMAIL_SEND_RESULT: 'Kết quả gửi email lời mời',
    TOUR_CANCEL_NOTICE_REQUESTED: 'Xếp hàng email hủy Tour', TOUR_CANCEL_NOTICE_STARTED: 'Bắt đầu gửi email hủy Tour',
    TOUR_CANCEL_NOTICE_SENT: 'Đã gửi email hủy Tour', TOUR_CANCEL_NOTICE_FAILED: 'Gửi email hủy Tour thất bại',
    ROSTER_EXPIRY_NOTICE_REQUESTED: 'Xếp hàng email hết hạn', ROSTER_EXPIRY_NOTICE_STARTED: 'Bắt đầu gửi email hết hạn',
    ROSTER_EXPIRY_NOTICE_SENT: 'Đã gửi email hết hạn', ROSTER_EXPIRY_NOTICE_FAILED: 'Gửi email hết hạn thất bại',
    INVITATION_REVOKE_NOTICE_REQUESTED: 'Xếp hàng email thu hồi mã', INVITATION_REVOKE_NOTICE_STARTED: 'Bắt đầu gửi email thu hồi mã',
    INVITATION_REVOKE_NOTICE_RESULT: 'Kết quả gửi email thu hồi mã',
    INVITATION_REISSUE_REQUESTED: 'Đại diện yêu cầu cấp mã mới', INVITATION_REISSUE_REQUEST_DECIDED: 'Staff xử lý yêu cầu cấp mã mới',
    INVITATION_RESEND_REQUESTED: 'Đại diện nhờ Staff gửi lại email', INVITATION_RESEND_REQUEST_DECIDED: 'Xử lý yêu cầu gửi lại email',
  } },
  { label: 'Tuyến', actions: {
    ROUTE_CREATED: 'Tạo tuyến', ROUTE_UPDATED: 'Sửa tuyến', ROUTE_DELETED: 'Xóa tuyến',
    ROUTE_REVISION_CREATED: 'Tạo phiên bản tuyến', ROUTE_REVISION_SUBMITTED: 'Gửi kiểm chứng tuyến', ROUTE_REVISION_RETURNED: 'Trả tuyến về Staff',
    ROUTE_TEST_PASSED: 'Chạy thử tuyến đạt', ROUTE_TEST_FAILED: 'Chạy thử tuyến không đạt',
    ROUTE_DEACTIVATED: 'Ngừng sử dụng tuyến', ROUTE_ACTIVATED: 'Mở lại tuyến',
  } },
  // The old POI list (backend `Features/Pois`, before versioned POIs). Its own group and wording, so its on/off
  // switch never reads like the versioned POI's "Ngưng dùng POI" / "Dùng lại POI" in the filter.
  { label: 'POI danh sách cũ', actions: {
    POI_CREATED: 'Tạo POI (danh sách cũ)', POI_UPDATED: 'Sửa POI (danh sách cũ)',
    POI_ACTIVATED: 'Bật lại POI (danh sách cũ)', POI_DEACTIVATED: 'Tắt POI (danh sách cũ)',
  } },
  { label: 'POI', actions: {
    POI_PROPOSAL_CREATED: 'Tạo đề xuất POI', POI_PROPOSAL_REVISION_CREATED: 'Tạo phiên bản POI', POI_PROPOSAL_SUBMITTED: 'Gửi kiểm chứng POI',
    POI_PROPOSAL_DISCARDED: 'Bỏ đề xuất POI', POI_PROPOSAL_DELETED: 'Xóa POI', POI_PROPOSAL_RETIRED: 'Ngưng dùng POI', POI_PROPOSAL_REACTIVATED: 'Dùng lại POI', POI_PROPOSAL_RESUBMITTED_SAME_POSE: 'Gửi kiểm lại POI cùng vị trí', POI_TECHNICAL_VERIFIED: 'Kiểm chứng POI đạt', POI_TECHNICAL_REJECTED: 'Kiểm chứng POI không đạt',
    POI_POSE_IMPORT_COMPLETED: 'Nhập POI từ file', POI_POSE_CAPTURE_VERIFIED: 'Ghi nhận vị trí trực tiếp trên robot',
    POI_CHECK_RUN_STARTED: 'Bắt đầu chạy robot kiểm chứng POI', POI_CHECK_RUN_RUNNING: 'Robot đang di chuyển tới POI',
    POI_CHECK_RUN_ARRIVED: 'Robot đã tới điểm POI', POI_CHECK_RUN_DEVIATED: 'Robot tới POI lệch quá ngưỡng',
    POI_CHECK_RUN_FAILED: 'Chạy robot kiểm chứng POI thất bại', POI_CHECK_RUN_TIMED_OUT: 'Quá giờ chạy robot kiểm chứng POI',
    POI_CHECK_RUN_CANCELLED: 'Hủy lượt kiểm chứng POI', POI_CHECK_RUN_CAMERA_CONFIRMED: 'Xác nhận hình ảnh camera POI đạt',
    POI_CHECK_RUN_CAMERA_REJECTED: 'Xác nhận hình ảnh camera POI không đạt',
    ROUTE_TEST_RUN_STARTED: 'Bắt đầu robot chạy thử tuyến', ROUTE_TEST_RUN_RUNNING: 'Robot đang chạy thử tuyến',
    ROUTE_TEST_RUN_LEG_ARRIVED: 'Robot tới một điểm khi chạy thử tuyến', ROUTE_TEST_RUN_PASSED: 'Robot chạy thử tuyến đạt',
    ROUTE_TEST_RUN_FAILED: 'Robot chạy thử tuyến không đạt', ROUTE_TEST_RUN_TIMED_OUT: 'Quá giờ robot chạy thử tuyến',
    ROUTE_TEST_RUN_CANCELLED: 'Hủy lượt robot chạy thử tuyến',
    ROUTE_TEST_RUN_LEG_FAILED: 'Robot lỗi một điểm khi chạy thử tuyến (đi tiếp)', ROUTE_TEST_RUN_ABORTED: 'Dừng lượt robot chạy thử tuyến',
    POI_NARRATION_DRAFT_CREATED: 'Viết bản thuyết minh đang soạn', POI_NARRATION_DRAFT_EDITED: 'Sửa bản thuyết minh đang soạn',
    POI_NARRATION_APPROVED: 'Duyệt thuyết minh', POI_NARRATION_DISCARDED: 'Bỏ bản thuyết minh đang soạn',
  } },
  { label: 'Bản đồ và robot', actions: {
    MAP_VERSION_UPLOADED: 'Tải lên bản đồ', MAP_DEPLOYMENT_CHECK_RECORDED: 'Kiểm tra triển khai bản đồ',
    MAP_VERSION_RETIRED: 'Ngừng sử dụng phiên bản bản đồ', MAP_VERSION_REOPENED: 'Mở lại phiên bản bản đồ',
    MAP_VERSION_REPLACED_UNCHECKED: 'Thay phiên bản bản đồ chưa kiểm',
    MAP_AREA_RETIRED: 'Ngừng sử dụng khu vực bản đồ', MAP_AREA_RESTORED: 'Khôi phục khu vực bản đồ', MAP_AREA_DELETED: 'Xóa khu vực bản đồ',
    MAP_VERSION_SCANNED: 'Tạo phiên bản bản đồ từ robot quét', MAP_VERSION_EDITED_UPLOADED: 'Tải lên bản đồ đã chỉnh',
    MAP_MODEL_SAVED: 'Lưu mô hình 3D của bản đồ', MAP_MODEL_REMOVED: 'Gỡ mô hình 3D của bản đồ',
    MAPPING_SESSION_STARTED: 'Bắt đầu quét bản đồ', MAPPING_SESSION_STOP_REQUESTED: 'Kết thúc quét bản đồ',
    MAPPING_SESSION_COMPLETED: 'Quét bản đồ xong', MAPPING_SESSION_CANCELLED: 'Hủy quét bản đồ', MAPPING_SESSION_FAILED: 'Quét bản đồ lỗi',
    PHYSICAL_ROBOT_REGISTERED: 'Đăng ký robot', PHYSICAL_ROBOT_RENAMED: 'Đổi tên robot', ROBOT_DEACTIVATED: 'Ngừng dùng robot', ROBOT_ACTIVATED: 'Mở lại robot',
    ROBOT_HOST_CHANGED: 'Đổi máy điều khiển của robot',
    ROBOT_MAP_ASSIGNED: 'Gán bản đồ cho robot', ROBOT_MAP_ASSIGNED_AFTER_SCAN: 'Robot nhận bản quét mới', ROBOT_MAP_CLEARED: 'Gỡ bản đồ khỏi robot', ROBOT_MAP_RELOAD_REQUESTED: 'Yêu cầu robot nạp lại bản đồ',
    ROBOT_CREDENTIAL_ISSUED: 'Cấp khóa robot', ROBOT_CREDENTIAL_ROTATED: 'Cấp lại khóa robot', ROBOT_CREDENTIAL_REVOKED: 'Thu hồi khóa robot',
    ROBOT_NAV_START_REQUESTED: 'Yêu cầu bật dẫn đường robot', ROBOT_NAV_STOP_REQUESTED: 'Yêu cầu tắt dẫn đường robot',
    ROBOT_INITIAL_POSE_SET: 'Đặt vị trí ban đầu cho robot',
    ROBOT_NAV_START_CONFIRMED_BY_TELEMETRY: 'Xác nhận dẫn đường đã bật theo telemetry',
  } },
]

/** Actions a student takes through an invitation link, with no account behind them. */
export const STUDENT_INVITATION_ACTIONS: ReadonlySet<string> = new Set(['INVITATION_ENTERED'])

const ACTION_LABELS: Record<string, string> = Object.assign({}, ...AUDIT_ACTION_GROUPS.map(group => group.actions))
const ENTITY_LABELS: Record<string, string> = {
  User: 'Tài khoản', Tour: 'Tour', GroupRegistration: 'Đăng ký đoàn', RosterRow: 'Dòng danh sách', RosterEmailChangeRequest: 'Yêu cầu đổi email',
  Invitation: 'Lời mời', Route: 'Tuyến', RouteRevision: 'Phiên bản tuyến', Poi: 'POI', PoiProposal: 'POI', PoiProposalRevision: 'Phiên bản POI', PoiNarrationRevision: 'Thuyết minh POI',
  PoiCheckRun: 'Lượt kiểm chứng POI',
  MapVersion: 'Bản đồ', MapArea: 'Khu vực bản đồ', Robot: 'Robot', PoiImport: 'Nhập POI', TourScheduleBlock: 'Khoá lịch',
}
const RESULT_LABELS: Record<string, { label: string; tone: 'ok' | 'warn' | 'danger' | 'muted' }> = {
  SUCCESS: { label: 'Thành công', tone: 'ok' }, OK: { label: 'Thành công', tone: 'ok' }, PASS: { label: 'Đạt', tone: 'ok' },
  FAIL: { label: 'Không đạt', tone: 'danger' }, FAILED: { label: 'Thất bại', tone: 'danger' },
  ACCEPTED: { label: 'Đã gửi', tone: 'ok' }, PENDING: { label: 'Đang chờ', tone: 'muted' }, UNKNOWN: { label: 'Chưa rõ kết quả', tone: 'warn' },
  SYSTEM: { label: 'Tự động', tone: 'muted' }, SYSTEM_NO_START: { label: 'Tự hủy: không bắt đầu đúng giờ', tone: 'warn' },
  DRAFT: { label: 'Đã lưu, chưa gửi', tone: 'muted' }, SUBMITTED: { label: 'Đã gửi', tone: 'muted' }, IMPORTED: { label: 'Đã nhập', tone: 'ok' },
  DISCARDED: { label: 'Đã bỏ', tone: 'muted' }, APPROVED: { label: 'Đã duyệt', tone: 'ok' },
}

export const auditActionLabel = (action: string) => ACTION_LABELS[action] ?? 'Thao tác khác'
export const isKnownAuditAction = (action: string) => Object.hasOwn(ACTION_LABELS, action)
export const auditEntityLabel = (entityType: string) => ENTITY_LABELS[entityType] ?? 'Đối tượng khác'
export const auditResult = (resultCode: string | null) => (resultCode ? RESULT_LABELS[resultCode] : undefined) ?? null
/**
 * Who did it: the system for its own auto-cancel (`SYSTEM_NO_START`), whatever the row carries; otherwise the account's
 * name; a student's invitation step when there is no account; otherwise the system.
 */
export const auditActorLabel = (entry: Pick<AuditLogEntry, 'action' | 'actorName'> & { resultCode?: string | null }) =>
  entry.resultCode === 'SYSTEM_NO_START' ? 'Hệ thống'
    : entry.actorName ?? (STUDENT_INVITATION_ACTIONS.has(entry.action) ? 'Học sinh (lời mời)' : 'Hệ thống')

/**
 * What a row is about, under its kind: a route row names the route (and for a revision, such as a test run, when that
 * revision was saved), so it never reads as the robot that ran it; otherwise the Tour, then the robot.
 */
export function auditTargetLabel(entry: Pick<AuditLogEntry, 'tourName' | 'robotCode' | 'routeName' | 'routeRevisionSavedAt'>, formatTime: (iso: string) => string): string | null {
  if (entry.routeName) return entry.routeRevisionSavedAt ? `${entry.routeName} · bản lưu ${formatTime(entry.routeRevisionSavedAt)}` : entry.routeName
  return entry.tourName ?? entry.robotCode
}
