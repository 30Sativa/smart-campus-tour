import type { MappingSessionView } from './api/mapping-sessions'

/**
 * Adding a map (upload or robot scan) and scanning with a robot (ADR-0092), in plain words:
 * "quét", "bản đồ đang dựng", "chưa kiểm", "đã kiểm" — never ROS names or approval/draft jargon.
 * Error codes are printed with their reason so a report to the robot team can quote them.
 */
export const mappingText = {
  importExistingMap: 'Nhập bản đồ có sẵn',
  importNewMapTitle: 'Nhập bản đồ có sẵn',
  /** "Quét bằng robot" at the top of Bản đồ: creates a new area by scanning with a robot. */
  scanWithRobot: 'Quét bằng robot',
  scanTitle: 'Quét bằng robot',
  scanDescription: 'Robot dựng bản đồ cho khu vực mới khi được lái quanh khu vực.',
  rescanTitle: 'Quét lại',
  rescanNote: 'Robot dựng lại bản đồ; xong sẽ thành phiên bản mới của khu vực này.',
  rescanBlockedByRobot: (robotCode: string) => `Bỏ gán ${robotCode} trước khi quét lại`,
  scanGuide: 'Sau khi bắt đầu, lái robot bằng teleop trên MiniPC; trang sẽ hiện bản đồ đang dựng.',
  /** "Tải phiên bản mới" on an area: only the .zip, the area is the one pressed. */
  uploadVersionTitle: 'Tải phiên bản mới',
  uploadVersionNote: 'Bản đã chỉnh sửa từ phiên bản trước; thành phiên bản mới của khu vực này',
  uploadVersionSubtitle: 'Phiên bản mới chưa robot nào dùng cho tới khi gán trong trang Robot.',
  zipHint: 'Gồm 1 tệp .yaml và 1 tệp .pgm ở gốc ZIP',
  uploadAction: 'Tải lên',
  uploadingAction: 'Đang tải…',
  /** On every version in the list: the stored package, as the server saved it. */
  downloadZip: 'Tải xuống .zip',
  start: 'Bắt đầu',
  starting: 'Đang bắt đầu…',
  noEligibleRobot: 'Chưa có robot nào quét được. Robot cần đã kết nối bằng khóa hiện tại, chưa gán bản đồ, không trong Tour và không đang quét.',
  unassign: 'Bỏ gán',
  unassigning: 'Đang bỏ gán…',
  unassignTitle: (mapLabel: string, robotCode: string) => `Bỏ gán ${mapLabel} khỏi ${robotCode}?`,
  unassignDescription: 'Robot sẽ không nhận Tour cho tới khi gán và kiểm lại.',
  /** Under a robot just unassigned in the scan popup that is still offline: the clear waits for it. */
  unassignPending: 'Robot sẽ nhận lệnh bỏ gán khi kết nối lại',
  /** Beside a greyed robot's name in the scan picker; the other refusals use the server's sentence (MAPPING_START_BLOCK). */
  scanReason: {
    scanning: 'đang quét',
    in_tour: 'đang trong Tour',
    no_key: 'chưa cấp khóa',
    assigned: (mapLabel: string) => `đang gán bản đồ ${mapLabel}`,
    offline: (since: string | null) => since ? `mất kết nối từ ${since}` : 'chưa kết nối lần nào',
  },
  /** Beside a robot that can scan, from its last poll. The owner asked for "online" here. */
  online: (ago: string) => `online ${ago}`,
  robotHint: 'Chọn robot đã xác nhận khóa, online trong 30 giây qua và chưa gán bản đồ.',
  guide: 'Lái robot bằng teleop trên MiniPC. Bấm Kết thúc khi đã đi hết khu vực.',
  /** The picture area before the robot's first frame: a short note, never a large empty box. */
  waitingFirstImage: 'Đang chờ robot gửi ảnh đầu tiên',
  waitingFirstImageDetail: 'Bản đồ đang dựng hiện ở đây khi robot bắt đầu quét. Thời gian quét tính từ ảnh đầu tiên.',
  lastPreview: (time: string) => `Ảnh mới nhất lúc ${time}`,
  noPreview: 'Chưa có ảnh bản đồ đang dựng.',
  waitingForRobot: 'Đang chờ robot',
  scanTime: 'Thời gian đã quét',
  /** Shown under "Đang chờ robot" once a minute passed with no picture; the command is printed as code. */
  noPreviewAfterMinute: { before: 'Chưa nhận ảnh từ robot sau 1 phút. Kiểm', command: 'robot fleet status', after: 'trên MiniPC hoặc Hủy phiên.' },
  previewAlt: (areaName: string) => `Bản đồ đang dựng của ${areaName}`,
  finish: 'Kết thúc',
  finishing: 'Đang gửi…',
  cancel: 'Hủy phiên quét',
  cancelTitle: (areaName: string) => `Hủy phiên quét ${areaName}?`,
  cancelDescription: 'Robot dừng quét và không lưu gì. Không tạo phiên bản bản đồ; robot trở về trạng thái đã kết nối, chưa gán bản đồ.',
  cancelReasonLabel: 'Lý do hủy',
  finishNeedsStart: 'Kết thúc được khi robot đã bắt đầu quét.',
  saving: 'Đang lưu và tải lên',
  savingDetail: 'Robot đang lưu bản đồ đang dựng thành gói và tải lên máy chủ.',
  done: (areaName: string, versionNumber: number | null) => `Đã tạo phiên bản ${versionNumber ? `v${versionNumber}` : 'mới'} cho ${areaName}`,
  doneNext: 'Phiên bản mới chưa kiểm. Bước tiếp theo: gán cho robot để kiểm.',
  assignToCheck: 'Gán cho robot để kiểm',
  openVersion: (versionNumber: number | null) => versionNumber ? `Xem phiên bản v${versionNumber}` : 'Xem phiên bản',
  cancelledReason: (note: string) => `Lý do: “${note}”.`,
  /** Under a finished session: the server keeps frames in memory only while the scan runs (ADR-0092). */
  noImageAfterEnd: 'Ảnh bản đồ đang dựng chỉ có trong lúc quét, máy chủ không lưu lại sau khi phiên kết thúc.',
  versionFact: 'Phiên bản bản đồ',
  versionUnchecked: (versionNumber: number | null) => `${versionNumber ? `v${versionNumber}` : 'Mới'} · chưa kiểm`,
  versionNone: 'Không tạo',
  cancelled: 'Đã hủy phiên quét',
  failed: 'Phiên quét bị lỗi',
  noVersion: 'Không tạo phiên bản bản đồ. Robot trở về trạng thái đã kết nối, chưa gán bản đồ.',
  retry: 'Thử lại',
  /** On a cancelled or failed session: opens a new scan with the same robot and area. */
  rescanArea: (areaName: string) => `Quét lại khu vực ${areaName}`,
  backToMaps: 'Về Bản đồ',
  retryStop: 'Robot vẫn đang quét: Thử lại gửi lệnh kết thúc lần nữa.',
  stillRunning: 'Robot báo chương trình quét vẫn chạy. Nếu không bắt đầu lại được, kiểm tra trên MiniPC.',
  codeLabel: 'Mã lỗi',
  /** The Robot page's map section while the robot scans. */
  robotScanning: (areaName: string, since: string) => `Đang quét khu vực ${areaName} từ ${since}`,
  openSession: 'Mở phiên quét',
  assignLocked: 'Robot đang quét bản đồ. Kết thúc hoặc hủy phiên quét rồi mới gán.',
  activeSessions: 'Phiên quét đang chạy',
  /** The dashboard's work list. */
  actionRunning: (areaName: string) => `Đang quét bản đồ ${areaName}`,
  actionSaving: (areaName: string) => `Đang lưu bản đồ quét ${areaName}`,
  actionFailed: (areaName: string) => `Quét bản đồ ${areaName} bị lỗi`,
  actionRobot: (robotCode: string, since: string) => `Robot ${robotCode}, bắt đầu lúc ${since}`,
  stateLabel: { RUNNING: 'Đang quét', SAVING: 'Đang lưu và tải lên', COMPLETED: 'Xong', CANCELLED: 'Đã hủy', FAILED: 'Lỗi' } as Record<MappingSessionView['state'], string>,
  edited: {
    upload: 'Tải bản chỉnh',
    uploading: 'Đang tải…',
    download: 'Tải về',
    hint: (areaName: string) => `Bản chỉnh sẽ thành phiên bản kế tiếp của ${areaName}.`,
  },
}

/** Why a session ended, by its code; an unknown code still prints with a generic reason. */
/**
 * Why a scan cannot start, by the server's code: the robot codes come in `mappingStart.reasonCode` (and as a 409 on
 * start when the list was stale); AREA_MAPPING depends on the area, so it only comes as a 409.
 */
const MAPPING_START_BLOCK: Record<string, string> = {
  ROBOT_DEACTIVATED: 'Robot đã ngừng dùng.',
  ROBOT_CREDENTIAL_NOT_CONFIRMED: 'MiniPC chưa kết nối bằng khóa hiện tại. Chạy robot fleet setup trên MiniPC.',
  ROBOT_MAP_ASSIGNED: 'Bỏ gán bản đồ cho robot trước khi quét.',
  ROBOT_MAPPING: 'Robot đang quét khu vực khác.',
  ROBOT_IN_TOUR: 'Robot đang hoặc sắp chạy Tour.',
  ROBOT_RESERVED: 'Robot đang hoặc sắp chạy Tour.',
  ROBOT_COMMAND_OPEN: 'Robot đang làm lệnh khác. Đợi lệnh đó xong rồi thử lại.',
  AREA_MAPPING: 'Khu vực này đang có phiên quét khác. Chọn khu vực khác hoặc đợi phiên đó xong.',
}

/** 409 codes on start whose reason is shown beside "Bắt đầu quét" (ROBOT_OFFLINE has its own sentence). */
export const MAPPING_START_GATE_CODES = ['ROBOT_OFFLINE', ...Object.keys(MAPPING_START_BLOCK)]

/** Of those, the ones about the robot: the robot list is read again so its rows and gate catch up. */
export const isRobotStartGateCode = (code: string) => code !== 'AREA_MAPPING' && MAPPING_START_GATE_CODES.includes(code)

/** One sentence for the reason beside "Bắt đầu quét"; `lastPollAgo` fills the offline one, an unknown code is quoted. */
export function mappingStartBlockText(code: string, lastPollAgo: string | null): string {
  if (code === 'ROBOT_OFFLINE') {
    return lastPollAgo
      ? `Robot mất kết nối (lần cuối ${lastPollAgo}). Kiểm robot fleet status trên MiniPC.`
      : 'Robot chưa kết nối lần nào. Kiểm robot fleet status trên MiniPC.'
  }
  return MAPPING_START_BLOCK[code] ?? `Chưa bắt đầu quét được với robot này.${code === 'UNKNOWN' ? '' : ` Mã lỗi: ${code}.`}`
}

const MAPPING_END_REASON: Record<string, string> = {
  SAVE_FAILED: 'Robot không lưu được bản đồ đang dựng.',
  PACKAGE_INVALID: 'Gói bản đồ robot tạo ra không hợp lệ.',
  UPLOAD_FAILED: 'Robot không tải được gói bản đồ lên máy chủ.',
  MAP_TOPIC_SILENT: 'Robot không còn nhận được bản đồ đang dựng nên không lưu được.',
  LAUNCH_FAILED: 'Robot không khởi động được chế độ quét bản đồ.',
  NAV_STOP_FAILED: 'Robot không tắt được điều hướng để bắt đầu quét.',
  BAD_COMMAND: 'Lệnh không hợp lệ: bridge trên MiniPC không đọc được lệnh quét (thường do bridge cũ hơn máy chủ). Cập nhật bridge trên MiniPC rồi bắt đầu lại.',
  STREAM_CHANGED: 'Kết nối của robot khởi động lại trước khi bắt đầu quét. Quét lại.',
  START_TIMEOUT: 'Robot không báo đã bắt đầu quét trong thời gian chờ.',
  STOP_TIMEOUT: 'Robot không báo đã lưu xong trong thời gian chờ.',
  ROBOT_LOST: 'Mất liên lạc với robot trong lúc quét.',
  CANCELLED_BY_STAFF: 'Technical Staff đã hủy phiên quét.',
  MAP_PACKAGE_DUPLICATE: 'Gói bản đồ trùng với một phiên bản đã có của khu vực này.',
  AREA_RETIRED: 'Khu vực đã ngừng sử dụng nên gói bản đồ không được lưu. Khôi phục khu vực rồi quét lại.',
}
export const mappingEndReasonText = (code: string | null | undefined) =>
  (code && MAPPING_END_REASON[code]) || 'Phiên quét dừng vì một lỗi chưa rõ.'
/** Why the robot refused a scan command (its ReasonCode), for the status line: the sentence when known, else the code. */
export const mappingCommandFailureText = (code: string) => MAPPING_END_REASON[code] ?? `Lỗi chưa rõ (mã ${code}).`
